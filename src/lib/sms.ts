import {
  OrderStatus,
  PickupType,
  SmsDeliveryStatus,
  SmsEventKind,
  SmsTemplateKind,
  type Butcher,
  type BuyerOrder,
  type Farm,
  type FarmSmsTemplate,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const DEFAULT_READY_TEMPLATE =
  "Hi {{buyerName}} — your order from {{farmName}} is ready for pickup at {{pickupAddress}}. {{pickupWindow}} Reply STOP to opt out. Ref {{orderRef}}";

export const DEFAULT_DAY_BEFORE_TEMPLATE =
  "Reminder from {{farmName}}: pickup tomorrow at {{pickupAddress}}. {{pickupWindow}} Reply STOP to opt out. Ref {{orderRef}}";

const STOP_KEYWORDS = new Set([
  "STOP",
  "STOPALL",
  "UNSUBSCRIBE",
  "CANCEL",
  "END",
  "QUIT",
]);

export type TemplateVars = {
  farmName: string;
  buyerName: string;
  pickupAddress: string;
  pickupWindow: string;
  orderRef: string;
};

export function twilioConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim(),
  );
}

/** Normalize to digits-only comparison key; prefer E.164 when possible. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 10) return null;
  if (trimmed.startsWith("+")) {
    return `+${digits}`;
  }
  if (digits.length === 10) {
    return `+1${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

export function isStopKeyword(body: string): boolean {
  const first = body.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  return STOP_KEYWORDS.has(first);
}

export function renderTemplate(body: string, vars: TemplateVars): string {
  return body
    .replaceAll("{{farmName}}", vars.farmName)
    .replaceAll("{{buyerName}}", vars.buyerName)
    .replaceAll("{{pickupAddress}}", vars.pickupAddress)
    .replaceAll("{{pickupWindow}}", vars.pickupWindow)
    .replaceAll("{{orderRef}}", vars.orderRef)
    .replace(/\s+/g, " ")
    .trim();
}

export function pickupAddressForOrder(
  order: BuyerOrder & { farm: Farm; butcher: Butcher | null },
): string {
  if (order.pickupType === PickupType.BUTCHER && order.butcher) {
    return `${order.butcher.name}, ${order.butcher.city}, ${order.butcher.state}`;
  }
  if (order.farm.pickupAddress?.trim()) {
    return `${order.farm.pickupAddress.trim()}, ${order.farm.city}, ${order.farm.state}`;
  }
  return `${order.farm.name} — ${order.farm.city}, ${order.farm.county} County, ${order.farm.state}`;
}

export function pickupWindowForOrder(order: BuyerOrder): string {
  const parts: string[] = [];
  if (order.pickupDate) {
    parts.push(
      `Pickup date: ${order.pickupDate.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "America/Indiana/Indianapolis",
      })}`,
    );
  }
  if (order.pickupWindowNotes?.trim()) {
    parts.push(order.pickupWindowNotes.trim());
  } else if (order.notes?.trim()) {
    parts.push(order.notes.trim());
  }
  return parts.join(" · ") || "We'll confirm your pickup window.";
}

export async function ensureFarmSmsTemplates(farmId: string) {
  const existing = await prisma.farmSmsTemplate.findMany({
    where: { farmId },
    select: { kind: true },
  });
  const have = new Set(existing.map((e) => e.kind));
  const missing: { farmId: string; kind: SmsTemplateKind; body: string }[] = [];
  if (!have.has(SmsTemplateKind.READY_FOR_PICKUP)) {
    missing.push({
      farmId,
      kind: SmsTemplateKind.READY_FOR_PICKUP,
      body: DEFAULT_READY_TEMPLATE,
    });
  }
  if (!have.has(SmsTemplateKind.DAY_BEFORE)) {
    missing.push({
      farmId,
      kind: SmsTemplateKind.DAY_BEFORE,
      body: DEFAULT_DAY_BEFORE_TEMPLATE,
    });
  }
  if (missing.length > 0) {
    await prisma.farmSmsTemplate.createMany({ data: missing });
  }
}

export async function getTemplateBody(
  farmId: string,
  kind: SmsTemplateKind,
): Promise<string> {
  await ensureFarmSmsTemplates(farmId);
  const row = await prisma.farmSmsTemplate.findUnique({
    where: { farmId_kind: { farmId, kind } },
  });
  return row?.body ?? (kind === SmsTemplateKind.DAY_BEFORE
    ? DEFAULT_DAY_BEFORE_TEMPLATE
    : DEFAULT_READY_TEMPLATE);
}

export async function isPhoneOptedOut(phoneE164: string, _farmId?: string): Promise<boolean> {
  const hit = await prisma.smsOptOut.findUnique({ where: { phoneE164 } });
  return Boolean(hit);
}

async function sendViaTwilio(to: string, body: string): Promise<{ sid: string } | { error: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const token = process.env.TWILIO_AUTH_TOKEN!.trim();
  const from = process.env.TWILIO_FROM_NUMBER!.trim();
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const params = new URLSearchParams({ To: to, From: from, Body: body });
  const callback = process.env.TWILIO_STATUS_CALLBACK_URL?.trim();
  if (callback) params.set("StatusCallback", callback);

  try {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      },
    );
    const json = (await res.json()) as { sid?: string; message?: string; error_message?: string };
    if (!res.ok || !json.sid) {
      return { error: json.message || json.error_message || `Twilio HTTP ${res.status}` };
    }
    return { sid: json.sid };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Twilio request failed" };
  }
}

export type SendPickupSmsResult = {
  eventId: string;
  status: SmsDeliveryStatus;
  skippedReason?: string;
};

export async function sendOrderPickupSms(opts: {
  orderId: string;
  kind: SmsEventKind;
  /** When true, mark order READY_FOR_PICKUP before/after send (for ready path). */
  markReady?: boolean;
}): Promise<SendPickupSmsResult> {
  const order = await prisma.buyerOrder.findUnique({
    where: { id: opts.orderId },
    include: { farm: true, butcher: true },
  });
  if (!order) {
    throw new Error("ORDER_NOT_FOUND");
  }

  const phone = normalizePhone(order.buyerPhone);
  const templateKind =
    opts.kind === SmsEventKind.DAY_BEFORE
      ? SmsTemplateKind.DAY_BEFORE
      : SmsTemplateKind.READY_FOR_PICKUP;

  if (opts.markReady && order.status !== OrderStatus.READY_FOR_PICKUP) {
    await prisma.buyerOrder.update({
      where: { id: order.id },
      data: { status: OrderStatus.READY_FOR_PICKUP },
    });
  }

  if (!phone) {
    const event = await prisma.orderSmsEvent.create({
      data: {
        orderId: order.id,
        kind: opts.kind,
        status: SmsDeliveryStatus.SKIPPED,
        toPhone: order.buyerPhone?.trim() || "(none)",
        body: "",
        errorMessage: "No buyer phone on order",
      },
    });
    return { eventId: event.id, status: SmsDeliveryStatus.SKIPPED, skippedReason: "no_phone" };
  }

  if (!order.smsOptIn) {
    const event = await prisma.orderSmsEvent.create({
      data: {
        orderId: order.id,
        kind: opts.kind,
        status: SmsDeliveryStatus.SKIPPED,
        toPhone: phone,
        body: "",
        errorMessage: "Buyer did not opt in to SMS",
      },
    });
    return { eventId: event.id, status: SmsDeliveryStatus.SKIPPED, skippedReason: "no_opt_in" };
  }

  if (await isPhoneOptedOut(phone, order.farmId)) {
    const event = await prisma.orderSmsEvent.create({
      data: {
        orderId: order.id,
        kind: opts.kind,
        status: SmsDeliveryStatus.SKIPPED,
        toPhone: phone,
        body: "",
        errorMessage: "Phone opted out (STOP)",
      },
    });
    return { eventId: event.id, status: SmsDeliveryStatus.SKIPPED, skippedReason: "opted_out" };
  }

  // Avoid duplicate successful sends of the same kind
  const prior = await prisma.orderSmsEvent.findFirst({
    where: {
      orderId: order.id,
      kind: opts.kind,
      status: { in: [SmsDeliveryStatus.SENT, SmsDeliveryStatus.QUEUED_DEV] },
    },
  });
  if (prior) {
    return {
      eventId: prior.id,
      status: prior.status,
      skippedReason: "already_sent",
    };
  }

  const template = await getTemplateBody(order.farmId, templateKind);
  const body = renderTemplate(template, {
    farmName: order.farm.name,
    buyerName: order.buyerName,
    pickupAddress: pickupAddressForOrder(order),
    pickupWindow: pickupWindowForOrder(order),
    orderRef: order.id.slice(0, 8),
  });

  if (!twilioConfigured()) {
    // Do not log phone numbers or message bodies (PII) in any environment.
    console.info("[sms:dev-stub]", {
      kind: opts.kind,
      farmId: order.farmId,
      orderId: order.id,
      bodyChars: body.length,
    });
    const event = await prisma.orderSmsEvent.create({
      data: {
        orderId: order.id,
        kind: opts.kind,
        status: SmsDeliveryStatus.QUEUED_DEV,
        toPhone: phone,
        body,
      },
    });
    return { eventId: event.id, status: SmsDeliveryStatus.QUEUED_DEV };
  }

  const result = await sendViaTwilio(phone, body);
  if ("error" in result) {
    const event = await prisma.orderSmsEvent.create({
      data: {
        orderId: order.id,
        kind: opts.kind,
        status: SmsDeliveryStatus.FAILED,
        toPhone: phone,
        body,
        errorMessage: result.error,
      },
    });
    return { eventId: event.id, status: SmsDeliveryStatus.FAILED, skippedReason: result.error };
  }

  const event = await prisma.orderSmsEvent.create({
    data: {
      orderId: order.id,
      kind: opts.kind,
      status: SmsDeliveryStatus.SENT,
      toPhone: phone,
      body,
      twilioSid: result.sid,
    },
  });
  return { eventId: event.id, status: SmsDeliveryStatus.SENT };
}

export async function recordOptOut(phoneRaw: string, reason?: string) {
  const phone = normalizePhone(phoneRaw);
  if (!phone) return null;
  return prisma.smsOptOut.upsert({
    where: { phoneE164: phone },
    create: {
      phoneE164: phone,
      reason: reason ?? "STOP",
    },
    update: {
      reason: reason ?? "STOP",
    },
  });
}

/** Start of "tomorrow" in Indiana for day-before job matching. */
export function indianaDayBounds(offsetDays: number): { start: Date; end: Date } {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Indiana/Indianapolis",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const nowParts = formatter.formatToParts(new Date());
  const y = Number(nowParts.find((p) => p.type === "year")?.value);
  const m = Number(nowParts.find((p) => p.type === "month")?.value);
  const d = Number(nowParts.find((p) => p.type === "day")?.value);
  // Construct UTC noon then shift by calendar days in local sense via Date.UTC
  const base = new Date(Date.UTC(y, m - 1, d + offsetDays, 12, 0, 0));
  const start = new Date(Date.UTC(y, m - 1, d + offsetDays, 0, 0, 0));
  const end = new Date(Date.UTC(y, m - 1, d + offsetDays + 1, 0, 0, 0));
  void base;
  return { start, end };
}

export function listTemplatePlaceholders(): string[] {
  return ["{{farmName}}", "{{buyerName}}", "{{pickupAddress}}", "{{pickupWindow}}", "{{orderRef}}"];
}

export type { FarmSmsTemplate };
