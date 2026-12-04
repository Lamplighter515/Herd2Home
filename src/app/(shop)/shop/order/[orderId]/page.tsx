import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { CHECKOUT_MODE_LABELS, PICKUP_LABELS } from "@/lib/labels";

export default async function OrderConfirmationPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ also?: string }>;
}) {
  const { orderId: accessToken } = await params;
  const { also } = await searchParams;
  const alsoTokens = also ? also.split(",").filter(Boolean) : [];
  const tokens = [accessToken, ...alsoTokens].filter((t) => t.length >= 20);

  if (tokens.length === 0) notFound();

  const orders = await prisma.buyerOrder.findMany({
    where: { accessToken: { in: tokens } },
    include: {
      farm: true,
      butcher: true,
      items: true,
    },
    orderBy: { createdAt: "asc" },
  });

  if (orders.length === 0) notFound();
  const primary = orders[0];
  const pending = primary.status === "DRAFT";

  return (
    <div className="shop-shell shop-section shop-confirm">
      <p className="shop-kicker">{pending ? "Request received" : "Reservation update"}</p>
      <h1>Thanks, {primary.buyerName}</h1>
      <p className="shop-hero-lede">
        {pending
          ? `${primary.farm.name} received your reservation request. Inventory and shares are not held until the farm confirms — this is not a paid commitment.`
          : `${primary.farm.name} has updated your order.`}
      </p>

      {orders.map((order) => (
        <section key={order.id} className="shop-confirm-block">
          <h2>{CHECKOUT_MODE_LABELS[order.checkoutMode]}</h2>
          <p className="shop-muted">
            {PICKUP_LABELS[order.pickupType]}
            {order.butcher ? ` · ${order.butcher.name}` : ` · ${order.farm.city}`} ·{" "}
            {order.status === "DRAFT" ? "pending request" : order.status}
          </p>
          <p className="shop-mono">Ref {order.accessToken.slice(0, 10)}…</p>

          {order.items.length > 0 ? (
            <ul className="shop-confirm-list">
              {order.items.map((item) => (
                <li key={item.id}>
                  {item.label} × {item.quantity}
                </li>
              ))}
            </ul>
          ) : null}

          {order.smsOptIn ? (
            <p className="shop-muted">
              You asked for pickup texts if the farm confirms this request.
            </p>
          ) : (
            <p className="shop-muted">No SMS opt-in on this request.</p>
          )}
        </section>
      ))}

      <div className="shop-hero-cta">
        <Link href={`/shop/${primary.farm.slug}`} className="shop-btn shop-btn-primary">
          Back to {primary.farm.name}
        </Link>
        <Link href="/shop" className="shop-btn shop-btn-ghost">
          All farms
        </Link>
      </div>
    </div>
  );
}
