import { NextResponse } from "next/server";
import { SmsEventKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { indianaDayBounds, sendOrderPickupSms } from "@/lib/sms";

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
 */
export async function POST(request: Request) {
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { start, end } = indianaDayBounds(1);
  const orders = await prisma.buyerOrder.findMany({
    where: {
      smsOptIn: true,
      buyerPhone: { not: null },
      pickupDate: { gte: start, lt: end },
      status: { in: ["RESERVED", "PAID", "READY_FOR_PICKUP"] },
    },
    select: { id: true },
  });

  const results = [];
  for (const order of orders) {
    const result = await sendOrderPickupSms({
      orderId: order.id,
      kind: SmsEventKind.DAY_BEFORE,
    });
    results.push({ orderId: order.id, status: result.status });
  }

  return NextResponse.json({
    pickupDay: start.toISOString().slice(0, 10),
    candidateCount: orders.length,
    results,
  });
}

export async function GET() {
  return NextResponse.json({ error: "method_not_allowed" }, { status: 405 });
}
