import { NextRequest, NextResponse } from "next/server";
import { ensureDatabaseSchema, getSql } from "@/lib/db";
import { downloadBufferFromDrive } from "@/lib/gdrive";
import { sendWhatsAppMedia, sendWhatsAppText } from "@/lib/whatsapp";

export const maxDuration = 60;

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const authHeader = req.headers.get("authorization");
  if (authHeader === `Bearer ${secret}`) return true;

  const { searchParams } = new URL(req.url);
  return searchParams.get("secret") === secret;
}

async function runReminderCron(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const targetNumber = (process.env.ALLOWED_WA_NUMBER || "").replace(
    /\D/g,
    ""
  );
  if (!targetNumber) {
    return NextResponse.json(
      { error: "ALLOWED_WA_NUMBER belum diatur." },
      { status: 500 }
    );
  }

  await ensureDatabaseSchema();
  const sql = getSql();

  const dueRows = await sql`
    SELECT
      r.id, r.code, r.title, r.message, r.remindat,
      m.drivefileid, m.mimetype, m.filename, m.driveurl
    FROM reminders r
    LEFT JOIN mediafiles m ON r.mediaid = m.id
    WHERE r.status = 'pending' AND r.remindat <= NOW()
    ORDER BY r.remindat ASC
    LIMIT 10
  `;

  let sentCount = 0;
  let failedCount = 0;

  for (const row of dueRows) {
    const claimed = await sql`
      UPDATE reminders
      SET status = 'processing'
      WHERE id = ${row.id} AND status = 'pending'
      RETURNING id
    `;
    if (claimed.length === 0) continue;

    const caption =
      `PENGINGAT TUGAS (${row.code})\n` +
      `*${row.title}*\n\n` +
      `${row.message}` +
      (row.driveurl ? `\n\nArsip Drive: ${row.driveurl}` : "");

    let sendResult: { ok: boolean; error?: string };

    try {
      if (row.drivefileid && row.mimetype && row.filename) {
        const buffer = await downloadBufferFromDrive(String(row.drivefileid));
        sendResult = await sendWhatsAppMedia(
          targetNumber,
          buffer,
          String(row.mimetype),
          String(row.filename),
          caption,
          row.driveurl ? String(row.driveurl) : null
        );
      } else {
        sendResult = await sendWhatsAppText(targetNumber, caption);
      }

      if (sendResult.ok) {
        await sql`
          UPDATE reminders
          SET status = 'sent', sentat = NOW()
          WHERE id = ${row.id}
        `;
        sentCount++;
      } else {
        await sql`
          UPDATE reminders SET status = 'failed' WHERE id = ${row.id}
        `;
        failedCount++;
      }
    } catch (err) {
      console.error(`Cron failed for reminder ${row.code}:`, err);
      await sql`
        UPDATE reminders SET status = 'failed' WHERE id = ${row.id}
      `;
      failedCount++;
    }
  }

  return NextResponse.json({
    ok: true,
    checked: dueRows.length,
    sent: sentCount,
    failed: failedCount,
  });
}

export async function GET(req: NextRequest) {
  return runReminderCron(req);
}

export async function POST(req: NextRequest) {
  return runReminderCron(req);
}
