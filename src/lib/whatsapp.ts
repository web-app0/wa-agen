/**
 * Layanan WhatsApp Gateway menggunakan Fonnte API (Scan QR, tanpa 2FA Meta).
 */

const FONNTE_SEND_URL = "https://api.fonnte.com/send";

function getFonnteToken(): string {
  const token = process.env.FONNTE_TOKEN;
  if (!token) {
    throw new Error("FONNTE_TOKEN belum diatur di Environment Variables.");
  }
  return token;
}

/**
 * Mengunduh file media dari URL sementara yang dikirim webhook Fonnte.
 */
export async function downloadMediaFromUrl(url: string): Promise<{
  buffer: Buffer;
  mimeType: string;
}> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Gagal mengunduh media dari webhook: ${res.status}`);
  }
  const mimeType =
    res.headers.get("content-type") || "application/octet-stream";
  const arrayBuf = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    mimeType,
  };
}

/**
 * Mengirim pesan teks ke WhatsApp via Fonnte.
 */
export async function sendWhatsAppText(
  to: string,
  body: string
): Promise<{ ok: boolean; error?: string }> {
  const token = getFonnteToken();
  const formData = new FormData();
  formData.append("target", to);
  formData.append("message", body.slice(0, 4096));

  const res = await fetch(FONNTE_SEND_URL, {
    method: "POST",
    headers: {
      Authorization: token,
    },
    body: formData,
  });

  const data = (await res.json()) as { status?: boolean; reason?: string };
  if (!res.ok || data.status === false) {
    return { ok: false, error: data.reason || `HTTP ${res.status}` };
  }
  return { ok: true };
}

/**
 * Mengirim media (foto/video) + caption ke WhatsApp via Fonnte.
 * Jika paket gratis Fonnte membatasi pengiriman file langsung,
 * otomatis fallback mengirim teks + tautan Google Drive.
 */
export async function sendWhatsAppMedia(
  to: string,
  buffer: Buffer,
  mimeType: string,
  filename: string,
  caption: string,
  driveUrl?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const token = getFonnteToken();
  const formData = new FormData();
  formData.append("target", to);
  formData.append("message", caption.slice(0, 4096));
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  formData.append("file", blob, filename);

  const res = await fetch(FONNTE_SEND_URL, {
    method: "POST",
    headers: {
      Authorization: token,
    },
    body: formData,
  });

  const data = (await res.json()) as { status?: boolean; reason?: string };
  if (res.ok && data.status !== false) {
    return { ok: true };
  }

  // Fallback aman ke pesan teks + tautan Drive jika attachment ditolak paket gratis
  if (driveUrl) {
    return sendWhatsAppText(to, `${caption}\n\nLihat media: ${driveUrl}`);
  }

  return { ok: false, error: data.reason || `HTTP ${res.status}` };
}
