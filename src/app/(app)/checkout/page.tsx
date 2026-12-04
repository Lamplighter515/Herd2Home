import Link from "next/link";
import { requireFarmContext } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/PageHeader";
import { CHECKOUT_MODE_LABELS, PICKUP_LABELS } from "@/lib/labels";
import {
  markReadyForPickupAction,
  sendDayBeforeReminderAction,
  updateOrderPickupDetailsAction,
} from "@/app/actions/sms";
import { twilioConfigured } from "@/lib/sms";

function smsBanner(sms?: string, detail?: string) {
  if (!sms) return null;
  const map: Record<string, string> = {
    queued: "Pickup SMS queued (dev) — Twilio env vars not set; message logged.",
    sent: "Pickup SMS sent via Twilio.",
    failed: `SMS send failed${detail ? `: ${detail}` : "."}`,
    skipped: `SMS skipped${detail ? ` (${detail})` : ""} — check phone, opt-in, or STOP list.`,
    missing: "Order not found for this farm.",
    no_date: "Set a pickup date before sending the day-before reminder.",
  };
  let text = map[sms] ?? `SMS status: ${sms}`;
  if (detail === "already" && (sms === "queued" || sms === "sent")) {
    text = "That SMS was already recorded for this order — not resent.";
  }
  return text;
}

function formatWhen(d: Date) {
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ sms?: string; detail?: string; saved?: string }>;
}) {
  const { farm } = await requireFarmContext();
  const { sms, detail, saved } = await searchParams;
  const live = twilioConfigured();

  const orders = await prisma.buyerOrder.findMany({
    where: { farmId: farm.id },
    include: {
      butcher: true,
      items: true,
      shareOwners: true,
      smsEvents: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  const banner = smsBanner(sms, detail);

  return (
    <div>
      <PageHeader
        farmName={farm.name}
        title="Checkout"
        description="Buyer orders, pickup readiness, and SMS reminders."
      />

      <div className="callout mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          Stripe remains stubbed. SMS mode:{" "}
          <strong>{live ? "Twilio live" : "queued (dev) stub"}</strong>
          {!live ? " — set TWILIO_* env vars for real sends." : null}
        </div>
        <Link href="/sms-templates" className="text-sm font-semibold text-[var(--brand)]">
          Edit SMS templates
        </Link>
      </div>

      {banner ? (
        <div className="card mb-4 border-[var(--brand)] bg-[color-mix(in_srgb,var(--brand)_8%,white)] p-4" role="status">
          {banner}
        </div>
      ) : null}
      {saved ? (
        <div className="card mb-4 p-4" role="status">
          Pickup details saved for order {saved.slice(0, 8)}…
        </div>
      ) : null}

      <div className="space-y-4">
        {orders.length === 0 ? (
          <div className="card p-6 muted">No buyer orders yet.</div>
        ) : (
          orders.map((order) => {
            const dateValue = order.pickupDate
              ? order.pickupDate.toISOString().slice(0, 10)
              : "";
            const canMarkReady =
              order.status === "RESERVED" ||
              order.status === "PAID" ||
              order.status === "DRAFT";
            return (
              <div key={order.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl">{order.buyerName}</h2>
                    <p className="muted mt-1 text-sm">
                      {CHECKOUT_MODE_LABELS[order.checkoutMode]} · {PICKUP_LABELS[order.pickupType]}{" "}
                      · {order.status}
                    </p>
                    <p className="mt-2 text-sm">
                      {order.buyerPhone ? (
                        <>
                          Phone: <span className="font-mono">{order.buyerPhone}</span>
                          {order.smsOptIn ? (
                            <span className="ml-2 rounded-full bg-[color-mix(in_srgb,var(--brand)_14%,white)] px-2 py-0.5 text-xs font-semibold text-[var(--brand)]">
                              SMS opt-in
                            </span>
                          ) : (
                            <span className="ml-2 text-xs text-[var(--muted)]">No SMS opt-in</span>
                          )}
                        </>
                      ) : (
                        <span className="muted">No phone on file</span>
                      )}
                    </p>
                  </div>
                  <div className="text-sm">
                    {order.stripePaymentIntentId ? (
                      <span className="font-mono text-[var(--muted)]">
                        {order.stripePaymentIntentId}
                      </span>
                    ) : (
                      <span className="muted">No Stripe id</span>
                    )}
                  </div>
                </div>
                {order.notes ? <p className="mt-3">{order.notes}</p> : null}
                {order.butcher ? (
                  <p className="muted mt-2 text-sm">Locker: {order.butcher.name}</p>
                ) : null}

                {order.items.length > 0 ? (
                  <div className="mt-4">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)]">
                      Items
                    </h3>
                    <ul className="mt-2 space-y-1">
                      {order.items.map((item) => (
                        <li key={item.id}>
                          {item.label} × {item.quantity}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {order.shareOwners.length > 0 ? (
                  <div className="mt-4">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)]">
                      Share owners (custom-exempt)
                    </h3>
                    <ul className="mt-2 space-y-1">
                      {order.shareOwners.map((owner) => (
                        <li key={owner.id}>
                          {owner.name} — {owner.sharePct}%
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <form
                  action={updateOrderPickupDetailsAction}
                  className="mt-5 grid gap-3 border-t border-[var(--line)] pt-4 md:grid-cols-[1fr_1fr_auto]"
                >
                  <input type="hidden" name="orderId" value={order.id} />
                  <label className="text-sm">
                    <span className="mb-1 block font-semibold">Pickup date</span>
                    <input
                      type="date"
                      name="pickupDate"
                      defaultValue={dateValue}
                      className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2"
                    />
                  </label>
                  <label className="text-sm md:col-span-1">
                    <span className="mb-1 block font-semibold">Pickup window / notes</span>
                    <input
                      name="pickupWindowNotes"
                      defaultValue={order.pickupWindowNotes ?? ""}
                      placeholder="Sat 10am–2pm"
                      className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2"
                    />
                  </label>
                  <div className="flex items-end">
                    <button type="submit" className="btn bg-[var(--muted)]">
                      Save pickup
                    </button>
                  </div>
                </form>

                <div className="mt-4 flex flex-wrap gap-2">
                  {(() => {
                    const readySms = [...order.smsEvents]
                      .reverse()
                      .find((e) => e.kind === "READY_FOR_PICKUP");
                    const canRetrySms =
                      order.status === "READY_FOR_PICKUP" &&
                      (!readySms ||
                        readySms.status === "FAILED" ||
                        readySms.status === "SKIPPED");
                    if (!canMarkReady && !canRetrySms) return null;
                    return (
                      <form action={markReadyForPickupAction}>
                        <input type="hidden" name="orderId" value={order.id} />
                        <input type="hidden" name="pickupDate" value={dateValue} />
                        <input
                          type="hidden"
                          name="pickupWindowNotes"
                          value={order.pickupWindowNotes ?? ""}
                        />
                        <button type="submit" className="btn">
                          {canMarkReady
                            ? "Mark ready for pickup + SMS"
                            : "Retry pickup SMS"}
                        </button>
                      </form>
                    );
                  })()}
                  {order.pickupDate ? (
                    <form action={sendDayBeforeReminderAction}>
                      <input type="hidden" name="orderId" value={order.id} />
                      <button type="submit" className="btn bg-[var(--brand-soft)]">
                        Send day-before reminder
                      </button>
                    </form>
                  ) : null}
                </div>

                <div className="mt-5 border-t border-[var(--line)] pt-4">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--muted)]">
                    Status timeline
                  </h3>
                  <ol className="mt-3 space-y-2 text-sm">
                    <li className="flex gap-3">
                      <span className="font-mono text-[var(--muted)]">
                        {formatWhen(order.createdAt)}
                      </span>
                      <span>Order created · {order.status === "DRAFT" ? "draft" : "reserved"}</span>
                    </li>
                    {order.smsEvents.map((ev) => (
                      <li key={ev.id} className="flex flex-col gap-1 sm:flex-row sm:gap-3">
                        <span className="shrink-0 font-mono text-[var(--muted)]">
                          {formatWhen(ev.createdAt)}
                        </span>
                        <span>
                          SMS {ev.kind.replaceAll("_", " ").toLowerCase()} ·{" "}
                          <strong>
                            {ev.status === "QUEUED_DEV"
                              ? "queued (dev)"
                              : ev.status.toLowerCase()}
                          </strong>
                          {ev.twilioSid ? (
                            <span className="muted"> · {ev.twilioSid}</span>
                          ) : null}
                          {ev.errorMessage ? (
                            <span className="muted"> — {ev.errorMessage}</span>
                          ) : null}
                          {ev.body ? (
                            <span className="mt-1 block text-[var(--muted)]">“{ev.body}”</span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                    {order.status === "READY_FOR_PICKUP" &&
                    !order.smsEvents.some((e) => e.kind === "READY_FOR_PICKUP") ? (
                      <li>Marked ready for pickup (no SMS event)</li>
                    ) : null}
                  </ol>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
