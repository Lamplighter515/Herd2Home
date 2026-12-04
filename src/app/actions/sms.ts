"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { SmsEventKind, SmsTemplateKind } from "@prisma/client";
import { requireFarmContext } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  ensureFarmSmsTemplates,
  sendOrderPickupSms,
  twilioConfigured,
} from "@/lib/sms";

function smsFlash(status: string, extra?: string) {
  const params = new URLSearchParams({ sms: status });
  if (extra) params.set("detail", extra);
  return `/checkout?${params.toString()}`;
}

export async function markReadyForPickupAction(formData: FormData) {
  const { farm } = await requireFarmContext();
  const orderId = String(formData.get("orderId") ?? "");
  const order = await prisma.buyerOrder.findFirst({
    where: { id: orderId, farmId: farm.id },
  });
  if (!order) redirect(smsFlash("missing"));

  const pickupWindowNotes = String(formData.get("pickupWindowNotes") ?? "").trim();
  const pickupDateRaw = String(formData.get("pickupDate") ?? "").trim();
  const pickupDate = pickupDateRaw ? new Date(`${pickupDateRaw}T12:00:00`) : undefined;

  await prisma.buyerOrder.update({
    where: { id: order.id },
    data: {
      ...(pickupWindowNotes ? { pickupWindowNotes } : {}),
      ...(pickupDate && !Number.isNaN(pickupDate.getTime()) ? { pickupDate } : {}),
    },
  });

  const result = await sendOrderPickupSms({
    orderId: order.id,
    kind: SmsEventKind.READY_FOR_PICKUP,
    markReady: true,
  });

  revalidatePath("/checkout");
  revalidatePath(`/shop/order/${order.id}`);

  if (result.skippedReason === "already_sent") {
    redirect(smsFlash(result.status === "QUEUED_DEV" ? "queued" : "sent", "already"));
  }
  if (result.status === "QUEUED_DEV") redirect(smsFlash("queued"));
  if (result.status === "SENT") redirect(smsFlash("sent"));
  if (result.status === "FAILED") redirect(smsFlash("failed", result.skippedReason));
  redirect(smsFlash("skipped", result.skippedReason));
}

export async function sendDayBeforeReminderAction(formData: FormData) {
  const { farm } = await requireFarmContext();
  const orderId = String(formData.get("orderId") ?? "");
  const order = await prisma.buyerOrder.findFirst({
    where: { id: orderId, farmId: farm.id },
  });
  if (!order) redirect(smsFlash("missing"));
  if (!order.pickupDate) redirect(smsFlash("no_date"));

  const result = await sendOrderPickupSms({
    orderId: order.id,
    kind: SmsEventKind.DAY_BEFORE,
  });

  revalidatePath("/checkout");
  if (result.skippedReason === "already_sent") {
    redirect(smsFlash(result.status === "QUEUED_DEV" ? "queued" : "sent", "already"));
  }
  if (result.status === "QUEUED_DEV") redirect(smsFlash("queued"));
  if (result.status === "SENT") redirect(smsFlash("sent"));
  if (result.status === "FAILED") redirect(smsFlash("failed", result.skippedReason));
  redirect(smsFlash("skipped", result.skippedReason));
}

export async function updateOrderPickupDetailsAction(formData: FormData) {
  const { farm } = await requireFarmContext();
  const orderId = String(formData.get("orderId") ?? "");
  const order = await prisma.buyerOrder.findFirst({
    where: { id: orderId, farmId: farm.id },
  });
  if (!order) redirect("/checkout?sms=missing");

  const pickupWindowNotes = String(formData.get("pickupWindowNotes") ?? "").trim() || null;
  const pickupDateRaw = String(formData.get("pickupDate") ?? "").trim();
  const pickupDate =
    pickupDateRaw && !Number.isNaN(new Date(`${pickupDateRaw}T12:00:00`).getTime())
      ? new Date(`${pickupDateRaw}T12:00:00`)
      : null;

  await prisma.buyerOrder.update({
    where: { id: order.id },
    data: { pickupWindowNotes, pickupDate },
  });
  revalidatePath("/checkout");
  redirect(`/checkout?saved=${order.id}`);
}

export async function updateFarmSmsTemplatesAction(formData: FormData) {
  const { farm } = await requireFarmContext();
  await ensureFarmSmsTemplates(farm.id);

  const ready = String(formData.get("readyBody") ?? "").trim();
  const dayBefore = String(formData.get("dayBeforeBody") ?? "").trim();
  const pickupAddress = String(formData.get("pickupAddress") ?? "").trim() || null;

  if (ready) {
    await prisma.farmSmsTemplate.update({
      where: { farmId_kind: { farmId: farm.id, kind: SmsTemplateKind.READY_FOR_PICKUP } },
      data: { body: ready },
    });
  }
  if (dayBefore) {
    await prisma.farmSmsTemplate.update({
      where: { farmId_kind: { farmId: farm.id, kind: SmsTemplateKind.DAY_BEFORE } },
      data: { body: dayBefore },
    });
  }
  await prisma.farm.update({
    where: { id: farm.id },
    data: { pickupAddress },
  });

  revalidatePath("/checkout");
  revalidatePath("/sms-templates");
  redirect("/sms-templates?saved=1");
}

export async function twilioModeLabel(): Promise<"live" | "dev"> {
  return twilioConfigured() ? "live" : "dev";
}
