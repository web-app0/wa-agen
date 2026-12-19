/**
 * Layanan Google Drive API ringan berbasis fetch (tanpa SDK berat)
 * menggunakan OAuth2 Refresh Token agar gratis dan kompatibel dengan Vercel Serverless.
 */

interface DriveUploadResult {
  driveFileId: string;
  driveUrl: string;
}

async function getGoogleAccessToken(): Promise<string> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Kredensial Google Drive (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN) belum lengkap."
    );
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal mendapatkan access token Google Drive: ${errText}`);
  }

  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

/**
 * Mengunggah buffer file (foto/video) ke folder Google Drive pribadi.
 */
export async function uploadBufferToDrive(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<DriveUploadResult> {
  const accessToken = await getGoogleAccessToken();
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;

  const metadata: Record<string, unknown> = {
    name: filename,
    mimeType,
  };
  if (folderId) {
    metadata.parents = [folderId];
  }

  const boundary = `zettbot_drive_${Date.now()}`;
  const metadataPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const closingPart = `\r\n--${boundary}--`;

  const bodyBuffer = Buffer.concat([
    Buffer.from(metadataPart, "utf8"),
    buffer,
    Buffer.from(closingPart, "utf8"),
  ]);

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: bodyBuffer,
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal upload ke Google Drive: ${errText}`);
  }

  const data = (await res.json()) as { id: string; webViewLink?: string };
  return {
    driveFileId: data.id,
    driveUrl:
      data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

/**
 * Mengunduh kembali file dari Google Drive untuk dikirim ulang ke WhatsApp saat pengingat tiba.
 */
export async function downloadBufferFromDrive(
  driveFileId: string
): Promise<Buffer> {
  const accessToken = await getGoogleAccessToken();
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      driveFileId
    )}?alt=media`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal mengunduh file dari Google Drive: ${errText}`);
  }

  const arrayBuf = await res.arrayBuffer();
  return Buffer.from(arrayBuf);
}
