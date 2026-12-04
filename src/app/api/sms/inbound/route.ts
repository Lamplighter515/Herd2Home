import { NextResponse } from "next/server";
import { isStopKeyword, normalizePhone, recordOptOut } from "@/lib/sms";
import {
  allowUnsignedTwilioWebhook,
  validateTwilioSignature,
} from "@/lib/twilio-validate";

const emptyTwiml = `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;

/**
 * Twilio inbound SMS webhook for STOP / opt-out.
 * Production requires a valid X-Twilio-Signature; local/dev may skip.
 */
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  const url = request.url;
  let params: Record<string, string> = {};

  if (contentType.includes("application/x-www-form-urlencoded")) {
    const form = await request.formData();
    for (const [key, value] of form.entries()) {
      if (typeof value === "string") params[key] = value;
    }
  } else if (contentType.includes("application/json")) {
    const json = (await request.json()) as Record<string, unknown>;
    for (const [key, value] of Object.entries(json)) {
      if (value != null) params[key] = String(value);
    }
  } else {
    const text = await request.text();
    const parsed = new URLSearchParams(text);
    params = Object.fromEntries(parsed.entries());
  }

  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() ?? "";
  const signature = request.headers.get("x-twilio-signature");
  const unsignedOk = allowUnsignedTwilioWebhook();

  if (!unsignedOk) {
    if (!authToken) {
      return NextResponse.json({ error: "twilio_not_configured" }, { status: 503 });
    }
    if (!validateTwilioSignature({ authToken, signature, url, params })) {
      return NextResponse.json({ error: "invalid_signature" }, { status: 403 });
    }
  }

  const from = params.From ?? "";
  const body = params.Body ?? "";
  const phone = normalizePhone(from);
  if (!phone) {
    return new NextResponse(emptyTwiml, {
      status: 200,
      headers: { "Content-Type": "text/xml" },
    });
  }

  if (isStopKeyword(body)) {
    await recordOptOut(phone, "STOP");
    console.info("[sms:opt-out]", { recorded: true });
  }

  return new NextResponse(emptyTwiml, {
    status: 200,
    headers: { "Content-Type": "text/xml" },
  });
}

export async function GET() {
  return NextResponse.json({ error: "method_not_allowed" }, { status: 405 });
}
