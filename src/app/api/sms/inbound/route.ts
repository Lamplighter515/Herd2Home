import { NextResponse } from "next/server";
import { isStopKeyword, normalizePhone, recordOptOut } from "@/lib/sms";

/**
 * Twilio inbound SMS webhook (Messaging → "A message comes in").
 *
 * Configure the webhook URL to: https://<your-host>/api/sms/inbound
 *
 * Dev: accepts form-urlencoded Twilio payloads without signature validation.
 * Production: set TWILIO_AUTH_TOKEN and validate X-Twilio-Signature before trusting
 * the body (not implemented in this pilot stub — add before public numbers).
 *
 * STOP / STOPALL / UNSUBSCRIBE / CANCEL / END / QUIT → global phone opt-out.
 */
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  let from = "";
  let body = "";

  if (contentType.includes("application/x-www-form-urlencoded")) {
    const form = await request.formData();
    from = String(form.get("From") ?? "");
    body = String(form.get("Body") ?? "");
  } else if (contentType.includes("application/json")) {
    const json = (await request.json()) as { From?: string; Body?: string };
    from = String(json.From ?? "");
    body = String(json.Body ?? "");
  } else {
    const text = await request.text();
    const params = new URLSearchParams(text);
    from = params.get("From") ?? "";
    body = params.get("Body") ?? "";
  }

  const phone = normalizePhone(from);
  if (!phone) {
    return new NextResponse(
      `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`,
      { status: 200, headers: { "Content-Type": "text/xml" } },
    );
  }

  if (isStopKeyword(body)) {
    await recordOptOut(phone, "STOP");
    console.info("[sms:opt-out]", { phone, body: body.trim() });
  }

  // Empty TwiML — Twilio STOP handling on long codes may also auto-reply.
  return new NextResponse(
    `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`,
    { status: 200, headers: { "Content-Type": "text/xml" } },
  );
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    route: "/api/sms/inbound",
    purpose: "Twilio inbound webhook for STOP/opt-out",
    stopKeywords: ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"],
    note: "POST form fields From + Body. Signature validation is a production follow-up.",
  });
}
