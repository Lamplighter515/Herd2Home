import { NextResponse } from "next/server";
import { SmsEventKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { takeRateLimit } from "@/lib/rate-limit";
import { indianaDayBounds, sendOrderPickupSms } from "@/lib/sms";

/** Cap Twilio/stub sends per cron invocation to avoid burst spend. */
const MAX_SENDS_PER_RUN = 25;

function authorizeCron(request: Request): boolean {
  const secret = process.env.SMS_CRON_SECRET?.trim();
  // Fail closed: never run bulk SMS without a configured secret.
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const alt = request.headers.get("x-sms-cron-secret")?.trim() ?? "";
  return bearer === secret || alt === secret;
}

/**
 * Cron endpoint: day-before pickup reminders (Indiana calendar day).
 * Requires `SMS_CRON_SECRET` via `Authorization: Bearer …` or `X-Sms-Cron-Secret`.
 * Rate-limited and capped per invocation.
 */
export async function POST(request: Request) {
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const limited = takeRateLimit("sms-day-before-cron", {
    limit: 4,
    windowMs: 60 * 60 * 1000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSec: limited.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } },
    );
  }

  const { start, end } = indianaDayBounds(1);
  const orders = await prisma.buyerOrder.findMany({
    where: {
      smsOptIn: true,
      buyerPhone: { not: null },
      pickupDate: { gte: start, lt: end },
      status: { in: ["RESERVED", "PAID", "READY_FOR_PICKUP"] },
      // Skip kinds already sent/queued in sendOrderPickupSms; still cap batch size.
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: MAX_SENDS_PER_RUN + 1,
  });

  const hasMore = orders.length > MAX_SENDS_PER_RUN;
  const batch = orders.slice(0, MAX_SENDS_PER_RUN);

  const results = [];
  for (const order of batch) {
    const result = await sendOrderPickupSms({
      orderId: order.id,
      kind: SmsEventKind.DAY_BEFORE,
    });
    results.push({ orderId: order.id, status: result.status });
  }

  return NextResponse.json({
    pickupDay: start.toISOString().slice(0, 10),
    candidateCount: batch.length,
    hasMore,
    maxPerRun: MAX_SENDS_PER_RUN,
    results,
  });
}

export async function GET() {
  return NextResponse.json({ error: "method_not_allowed" }, { status: 405 });
}
