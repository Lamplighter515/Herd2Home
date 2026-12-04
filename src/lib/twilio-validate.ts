import { createHmac, timingSafeEqual } from "crypto";

/** Local/dev only: allow unsigned webhooks when not hosted on Cursor. */
export function allowUnsignedTwilioWebhook(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    !process.env.CURSOR_APP_ID &&
    process.env.TWILIO_SKIP_SIGNATURE !== "false"
  );
}

/**
 * Validate Twilio's X-Twilio-Signature (HMAC-SHA1 of URL + sorted form params).
 * @see https://www.twilio.com/docs/usage/security#validating-requests
 */
export function validateTwilioSignature(opts: {
  authToken: string;
  signature: string | null;
  url: string;
  params: Record<string, string>;
}): boolean {
  if (!opts.signature) return false;
  const sorted = Object.keys(opts.params)
    .sort()
    .reduce((acc, key) => acc + key + opts.params[key], opts.url);
  const digest = createHmac("sha1", opts.authToken).update(sorted, "utf8").digest("base64");
  try {
    const a = Buffer.from(digest);
    const b = Buffer.from(opts.signature);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
