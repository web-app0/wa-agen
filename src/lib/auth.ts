import crypto from "crypto";
import { cookies } from "next/headers";

const SESSION_COOKIE_NAME = "wa_agen_session";

function getSecret(): string {
  return (
    process.env.CRON_SECRET ||
    process.env.DASHBOARD_PIN ||
    "fallback-dev-secret-change-in-prod"
  );
}

/**
 * Membuat token sesi HMAC sederhana untuk otentikasi Web Dashboard.
 */
export function createSessionToken(pin: string): string {
  const payload = `${pin}:${Date.now()}`;
  const hmac = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("hex");
  return Buffer.from(`${payload}:${hmac}`).toString("base64url");
}

/**
 * Memverifikasi token sesi dari cookie browser.
 */
export function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const expectedPin = process.env.DASHBOARD_PIN;
  if (!expectedPin) return false;

  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const parts = decoded.split(":");
    if (parts.length !== 3) return false;

    const [pin, timestamp, signature] = parts;
    if (pin !== expectedPin) return false;

    const expectedHmac = crypto
      .createHmac("sha256", getSecret())
      .update(`${pin}:${timestamp}`)
      .digest("hex");

    return crypto.timingSafeEqual(
      Buffer.from(signature, "utf8"),
      Buffer.from(expectedHmac, "utf8")
    );
  } catch {
    return false;
  }
}

export async function isDashboardAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export { SESSION_COOKIE_NAME };
