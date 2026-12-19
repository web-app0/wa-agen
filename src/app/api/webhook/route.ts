import { NextRequest, NextResponse } from "next/server";
import {
  ensureDatabaseSchema,
  generateReminderCode,
  getSql,
} from "@/lib/db";
import { uploadBufferToDrive } from "@/lib/gdrive";
import { processUserMessage, type ChatHistoryItem } from "@/lib/gemini";
import { downloadMediaFromUrl, sendWhatsAppText } from "@/lib/whatsapp";

export const maxDuration = 60;

function normalizeWaNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

export async function GET() {
  return NextResponse.json({
    status: "ok",
    gateway: "fonnte",
  });
}

interface FonnteWebhookPayload {
  sender?: string;
  message?: string;
  url?: string;
  filename?: string;
  type?: string;
}

/**
 * Menerima pesan WhatsApp masuk dari webhook Fonnte.
 */
export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let payload: FonnteWebhookPayload = {};

    if (contentType.includes("application/json")) {
      payload = (await req.json()) as FonnteWebhookPayload;
    } else {
      const formData = await req.formData();
      payload = {
        sender: String(formData.get("sender") || ""),
        message: String(formData.get("message") || ""),
        url: formData.get("url") ? String(formData.get("url")) : undefined,
        filename: formData.get("filename")
          ? String(formData.get("filename"))
          : undefined,
        type: formData.get("type") ? String(formData.get("type")) : undefined,
      };
    }

    if (!payload.sender) {
      return NextResponse.json({ status: "ignored_no_sender" });
    }

    const senderDigits = normalizeWaNumber(payload.sender);
    const allowedDigits = normalizeWaNumber(
      process.env.ALLOWED_WA_NUMBER || ""
    );

    if (!allowedDigits || senderDigits !== allowedDigits) {
      return NextResponse.json({ status: "ignored_unauthorized_number" });
    }

    const textContent = (payload.message || "").trim();
    const mediaUrl = payload.url?.trim() || "";

    if (!textContent && !mediaUrl) {
      return NextResponse.json({ status: "ignored_empty" });
    }

    await ensureDatabaseSchema();
    const sql = getSql();

    let uploadedMediaDbId: number | null = null;
    let downloadedBuffer: Buffer | undefined;
    let downloadedMime: string | undefined;
    let driveUrl: string | undefined;

    if (mediaUrl) {
      const downloaded = await downloadMediaFromUrl(mediaUrl);
      downloadedBuffer = downloaded.buffer;
      downloadedMime = downloaded.mimeType;

      const ext = downloaded.mimeType.includes("video")
        ? "mp4"
        : downloaded.mimeType.includes("png")
          ? "png"
          : "jpg";
      const filename =
        payload.filename || `wa_media_${Date.now()}.${ext}`;

      const driveRes = await uploadBufferToDrive(
        downloaded.buffer,
        filename,
        downloaded.mimeType
      );
      driveUrl = driveRes.driveUrl;

      const insertedMedia = await sql`
        INSERT INTO mediafiles (drivefileid, driveurl, mimetype, filename)
        VALUES (${driveRes.driveFileId}, ${driveRes.driveUrl}, ${downloaded.mimeType}, ${filename})
        RETURNING id
      `;
      uploadedMediaDbId = Number(insertedMedia[0].id);
    }

    const historyRows = await sql`
      SELECT role, content FROM chatlogs
      ORDER BY id DESC
      LIMIT 6
    `;
    const chatHistory: ChatHistoryItem[] = historyRows
      .reverse()
      .map((r) => ({
        role: r.role === "model" ? "model" : "user",
        content: String(r.content),
      }));

    const aiResult = await processUserMessage({
      text: textContent,
      imageBuffer: downloadedBuffer,
      imageMimeType: downloadedMime,
      hasVideo: Boolean(downloadedMime?.startsWith("video/")),
      chatHistory,
    });

    let finalReply = aiResult.reply;

    if (aiResult.intent === "reminder" && aiResult.reminder) {
      const code = await generateReminderCode();
      const remindDate = new Date(aiResult.reminder.remindAtIso);

      if (Number.isNaN(remindDate.getTime())) {
        finalReply =
          "Maaf, saya belum bisa membaca tanggal dan jam pengingatnya. Bisa sebutkan lebih spesifik? (Contoh: besok jam 09:00)";
      } else {
        await sql`
          INSERT INTO reminders (code, title, message, remindat, status, mediaid)
          VALUES (
            ${code},
            ${aiResult.reminder.title.slice(0, 255)},
            ${aiResult.reminder.message},
            ${remindDate.toISOString()},
            'pending',
            ${uploadedMediaDbId}
          )
        `;

        const formattedWib = remindDate.toLocaleString("id-ID", {
          timeZone: "Asia/Jakarta",
          dateStyle: "full",
          timeStyle: "short",
        });

        finalReply =
          `${aiResult.reply}\n\n` +
          `Kode: *${code}*\n` +
          `Jadwal: ${formattedWib} WIB` +
          (driveUrl ? `\nArsip Drive: ${driveUrl}` : "");
      }
    } else if (driveUrl) {
      finalReply += `\n\n(Media tersimpan di Google Drive: ${driveUrl})`;
    }

    await sql`
      INSERT INTO chatlogs (role, content, hasmedia)
      VALUES ('user', ${textContent || "[Media]"}, ${Boolean(mediaUrl)})
    `;
    await sql`
      INSERT INTO chatlogs (role, content, hasmedia)
      VALUES ('model', ${finalReply}, FALSE)
    `;

    await sendWhatsAppText(senderDigits, finalReply);

    return NextResponse.json({ status: "ok", intent: aiResult.intent });
  } catch (error) {
    console.error("Webhook error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal error" },
      { status: 500 }
    );
  }
}
