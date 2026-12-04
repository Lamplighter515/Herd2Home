"use server";

import { createHash, randomBytes } from "crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CheckoutMode, OrderStatus, PickupType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { takeRateLimit } from "@/lib/rate-limit";
import {
  emptyCart,
  packageLabel,
  readCart,
  remainingSharePct,
  resolveCart,
  shareLabel,
  sharePriceCents,
  writeCart,
  type CartItem,
  type CartState,
  type ShareCartItem,
} from "@/lib/shop";

function parseSharePct(raw: FormDataEntryValue | null): ShareCartItem["sharePct"] | null {
  const n = Number(raw);
  if (n === 25 || n === 50 || n === 100) return n;
  return null;
}

function newAccessToken(): string {
  return randomBytes(32).toString("base64url");
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function isValidPhone(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15 && value.length <= 32;
}

async function clientKey(): Promise<string> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || h.get("x-real-ip") || "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

/** Only allow same-origin relative shop paths — never open redirects. */
function safeShopReturnTo(raw: FormDataEntryValue | null, farmSlug: string): string {
  const fallback = `/shop/${farmSlug}`;
  const value = String(raw ?? fallback).trim();
  if (!value.startsWith("/shop")) return fallback;
  if (value.startsWith("//") || value.includes("://") || value.includes("\\")) return fallback;
  return value.split("?")[0] || fallback;
}

async function mutateCart(mutator: (cart: CartState) => CartState | { error: string }) {
  const cart = await readCart();
  const result = mutator(cart);
  if ("error" in result) {
    return result;
  }
  await writeCart(result);
  revalidatePath("/shop");
  return { ok: true as const };
}

export async function addRetailToCartAction(formData: FormData) {
  const packageId = String(formData.get("packageId") ?? "");
  const farmSlug = String(formData.get("farmSlug") ?? "");
  const returnTo = safeShopReturnTo(formData.get("returnTo"), farmSlug);

  const pkg = await prisma.freezerPackage.findUnique({
    where: { id: packageId },
    include: { farm: true },
  });
  if (!pkg || pkg.status !== "AVAILABLE" || pkg.inspectionPath !== "INSPECTED_RETAIL") {
    redirect(`${returnTo}?error=unavailable`);
  }
  if (pkg.farm.slug !== farmSlug) {
    redirect(`${returnTo}?error=farm`);
  }

  const result = await mutateCart((cart) => {
    if (cart.farmSlug && cart.farmSlug !== farmSlug) {
      return { error: "mixed" };
    }
    if (cart.items.some((i) => i.kind === "retail" && i.packageId === packageId)) {
      return cart;
    }
    const item: CartItem = { kind: "retail", packageId, farmSlug };
    return { farmSlug, items: [...cart.items, item] };
  });

  if ("error" in result) {
    redirect(`${returnTo}?error=mixed-farm`);
  }
  redirect("/shop/cart");
}

export async function addShareToCartAction(formData: FormData) {
  const animalId = String(formData.get("animalId") ?? "");
  const farmSlug = String(formData.get("farmSlug") ?? "");
  const sharePct = parseSharePct(formData.get("sharePct"));
  const returnTo = safeShopReturnTo(formData.get("returnTo"), farmSlug);

  if (!sharePct) {
    redirect(`${returnTo}?error=share-size`);
  }

  const animal = await prisma.animal.findUnique({
    where: { id: animalId },
    include: { farm: true, shareRoster: true },
  });
  const shareStatusOk =
    animal &&
    animal.listedForShare &&
    (animal.status === "PASTURE" ||
      animal.status === "ON_FARM" ||
      animal.status === "RESERVED_SHARE");
  if (!shareStatusOk) {
    redirect(`${returnTo}?error=unavailable`);
  }
  if (animal.farm.slug !== farmSlug) {
    redirect(`${returnTo}?error=farm`);
  }
  if (sharePct > remainingSharePct(animal)) {
    redirect(`${returnTo}?error=share-full`);
  }

  const result = await mutateCart((cart) => {
    if (cart.farmSlug && cart.farmSlug !== farmSlug) {
      return { error: "mixed" };
    }
    const without = cart.items.filter(
      (i) => !(i.kind === "share" && i.animalId === animalId),
    );
    const item: CartItem = { kind: "share", animalId, farmSlug, sharePct };
    return { farmSlug, items: [...without, item] };
  });

  if ("error" in result) {
    redirect(`${returnTo}?error=mixed-farm`);
  }
  redirect("/shop/cart");
}

export async function removeCartItemAction(formData: FormData) {
  const kind = String(formData.get("kind") ?? "");
  const id = String(formData.get("id") ?? "");

  await mutateCart((cart) => {
    const items = cart.items.filter((item) => {
      if (kind === "retail" && item.kind === "retail") return item.packageId !== id;
      if (kind === "share" && item.kind === "share") return item.animalId !== id;
      return true;
    });
    return items.length === 0 ? emptyCart() : { ...cart, items };
  });
  redirect("/shop/cart");
}

export async function clearCartAction() {
  await writeCart(emptyCart());
  revalidatePath("/shop");
  redirect("/shop");
}

/**
 * Public checkout creates a *pending reservation request* (DRAFT).
 * It does not reserve freezer inventory, alter share roster capacity,
 * or create a payment commitment.
 */
export async function placeOrderAction(formData: FormData) {
  const key = await clientKey();
  const limited = takeRateLimit(`shop-checkout:${key}`, {
    limit: 8,
    windowMs: 15 * 60 * 1000,
  });
  if (!limited.ok) {
    redirect("/shop/checkout?error=rate");
  }

  const cart = await readCart();
  const resolved = await resolveCart(cart);

  if (!resolved.farm || (resolved.retail.length === 0 && resolved.shares.length === 0)) {
    redirect("/shop/cart?error=empty");
  }
  if (resolved.errors.length > 0) {
    redirect("/shop/cart?error=stale");
  }

  const buyerName = String(formData.get("buyerName") ?? "").trim();
  const buyerEmailRaw = String(formData.get("buyerEmail") ?? "").trim();
  const buyerPhoneRaw = String(formData.get("buyerPhone") ?? "").trim();
  const buyerEmail = buyerEmailRaw || null;
  const buyerPhone = buyerPhoneRaw || null;
  const smsOptIn = String(formData.get("smsOptIn") ?? "") === "on";
  const notesRaw = String(formData.get("notes") ?? "").trim();
  const notes = notesRaw ? notesRaw.slice(0, 500) : null;
  const pickupWindowNotes =
    String(formData.get("pickupWindowNotes") ?? "").trim().slice(0, 300) || notes;
  const pickupDateRaw = String(formData.get("pickupDate") ?? "").trim();
  const pickupDate =
    pickupDateRaw && !Number.isNaN(new Date(`${pickupDateRaw}T12:00:00`).getTime())
      ? new Date(`${pickupDateRaw}T12:00:00`)
      : null;
  const pickupRaw = String(formData.get("pickupType") ?? "FARM");
  const pickupType = pickupRaw === "BUTCHER" ? PickupType.BUTCHER : PickupType.FARM;
  const butcherIdRaw = String(formData.get("butcherId") ?? "");
  const butcherId = pickupType === PickupType.BUTCHER && butcherIdRaw ? butcherIdRaw : null;

  if (!buyerName || buyerName.length < 2 || buyerName.length > 80) {
    redirect("/shop/checkout?error=name");
  }
  if (!buyerEmail && !buyerPhone) {
    redirect("/shop/checkout?error=contact");
  }
  if (buyerEmail && !isValidEmail(buyerEmail)) {
    redirect("/shop/checkout?error=contact");
  }
  if (buyerPhone && !isValidPhone(buyerPhone)) {
    redirect("/shop/checkout?error=contact");
  }
  if (smsOptIn && !buyerPhone) {
    redirect("/shop/checkout?error=sms-phone");
  }
  if (pickupType === PickupType.BUTCHER) {
    const butcher = await prisma.butcher.findFirst({
      where: { id: butcherId ?? undefined, farmId: resolved.farm.id },
    });
    if (!butcher) {
      redirect("/shop/checkout?error=butcher");
    }
  }

  const farmId = resolved.farm.id;
  const accessTokens: string[] = [];

  await prisma
    .$transaction(async (tx) => {
      if (resolved.retail.length > 0) {
        const accessToken = newAccessToken();
        await tx.buyerOrder.create({
          data: {
            accessToken,
            farmId,
            butcherId,
            buyerName,
            buyerEmail,
            buyerPhone,
            smsOptIn,
            pickupDate,
            pickupWindowNotes,
            checkoutMode: CheckoutMode.INSPECTED_RETAIL,
            pickupType,
            status: OrderStatus.DRAFT,
            stripePaymentIntentId: null,
            notes:
              notes ??
              "Pending reservation request — inventory not held until the farm confirms.",
            items: {
              create: resolved.retail.map(({ pkg }) => ({
                packageId: pkg.id,
                label: packageLabel(pkg),
                quantity: 1,
              })),
            },
          },
        });
        // Intentionally do NOT mark packages RESERVED.
        accessTokens.push(accessToken);
      }

      if (resolved.shares.length > 0) {
        for (const row of resolved.shares) {
          const ownerField = `owners_${row.animal.id}`;
          const ownersRaw = String(formData.get(ownerField) ?? "").trim();
          const ownerNames = ownersRaw
            .split(/[\n,]+/)
            .map((s) => s.trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 8);
          if (ownerNames.length === 0) {
            throw new Error("SHARE_OWNERS");
          }

          const fresh = await tx.animal.findUnique({
            where: { id: row.animal.id },
            include: { shareRoster: true },
          });
          if (
            !fresh ||
            !fresh.listedForShare ||
            !(
              fresh.status === "PASTURE" ||
              fresh.status === "ON_FARM" ||
              fresh.status === "RESERVED_SHARE"
            )
          ) {
            throw new Error("SHARE_GONE");
          }
          if (row.item.sharePct > remainingSharePct(fresh)) {
            throw new Error("SHARE_FULL");
          }

          const accessToken = newAccessToken();
          await tx.buyerOrder.create({
            data: {
              accessToken,
              farmId,
              butcherId,
              buyerName,
              buyerEmail,
              buyerPhone,
              smsOptIn,
              pickupDate,
              pickupWindowNotes,
              checkoutMode: CheckoutMode.CUSTOM_EXEMPT_SHARE,
              pickupType,
              status: OrderStatus.DRAFT,
              stripePaymentIntentId: null,
              notes: [
                notes,
                `Pending share request: ${shareLabel(row.item.sharePct)} of ${fresh.tag}`,
                `Requested deposit stub ${sharePriceCents(fresh, row.item.sharePct)} cents`,
                `Requested owners: ${ownerNames.join(", ")}`,
                "Share roster and inventory are not changed until the farm confirms.",
              ]
                .filter(Boolean)
                .join(" · ")
                .slice(0, 1000),
              items: {
                create: [
                  {
                    label: `${shareLabel(row.item.sharePct)} · ${fresh.tag} (pending request)`,
                    quantity: 1,
                  },
                ],
              },
            },
          });
          // Intentionally do NOT write ShareOwner rows (would consume capacity).
          accessTokens.push(accessToken);
        }
      }
    })
    .catch((err: unknown) => {
      const code = err instanceof Error ? err.message : "";
      if (code === "SHARE_OWNERS") redirect("/shop/checkout?error=owners");
      if (code === "SHARE_GONE" || code === "SHARE_FULL") redirect("/shop/cart?error=stale");
      throw err;
    });

  await writeCart(emptyCart());
  revalidatePath("/shop");
  redirect(
    `/shop/order/${accessTokens[0]}${accessTokens.length > 1 ? `?also=${accessTokens.slice(1).join(",")}` : ""}`,
  );
}
