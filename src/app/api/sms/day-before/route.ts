import { NextResponse } from "next/server";
import { SmsEventKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { indianaDayBounds, sendOrderPickupSms } from "@/lib/sms";

/**
 * Optional cron/job endpoint: send day-before reminders for orders whose
 * pickupDate falls on tomorrow (America/Indiana/Indianapolis calendar day).
 *
 * Auth: set SMS_CRON_SECRET and pass Authorization: Bearer <secret>
 * (or ?secret=). In local/dev without a secret, the route still runs.
 */
export async function POST(request: Request) {
  const secret = process.env.SMS_CRON_SECRET?.trim();
  if (secret) {
    const header = request.headers.get("authorization") ?? "";
    const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
    const url = new URL(request.url);
    const q = url.searchParams.get("secret") ?? "";
    if (bearer !== secret && q !== secret) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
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
    results.push({ orderId: order.id, ...result });
  }

  return NextResponse.json({
    pickupDay: start.toISOString().slice(0, 10),
    candidateCount: orders.length,
    results,
  });
}

export async function GET(request: Request) {
  return POST(request);
}
