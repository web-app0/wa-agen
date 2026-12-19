import { NextRequest, NextResponse } from "next/server";
import { isDashboardAuthenticated } from "@/lib/auth";
import {
  ensureDatabaseSchema,
  generateReminderCode,
  getSql,
} from "@/lib/db";

export async function GET(req: NextRequest) {
  if (!(await isDashboardAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await ensureDatabaseSchema();
  const sql = getSql();

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") || "").trim();
  const status = (searchParams.get("status") || "all").trim();
  const limit = Math.min(Math.max(Number(searchParams.get("limit") || 10), 1), 50);
  const offset = Math.max(Number(searchParams.get("offset") || 0), 0);

  const searchPattern = `%${q}%`;
  const hasSearch = q.length > 0;
  const hasStatus = status !== "all";

  const rows = await sql`
    SELECT
      r.id, r.code, r.title, r.message, r.remindat, r.status,
      r.mediaid, r.createdat, r.sentat,
      m.drivefileid, m.driveurl, m.mimetype, m.filename
    FROM reminders r
    LEFT JOIN mediafiles m ON r.mediaid = m.id
    WHERE
      (${!hasStatus} OR r.status = ${status})
      AND (${!hasSearch} OR r.title ILIKE ${searchPattern} OR r.message ILIKE ${searchPattern} OR r.code ILIKE ${searchPattern})
    ORDER BY r.remindat DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

  const countRows = await sql`
    SELECT COUNT(*)::int AS total
    FROM reminders r
    WHERE
      (${!hasStatus} OR r.status = ${status})
      AND (${!hasSearch} OR r.title ILIKE ${searchPattern} OR r.message ILIKE ${searchPattern} OR r.code ILIKE ${searchPattern})
  `;

  const statsRows = await sql`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
      COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
      COUNT(*) FILTER (WHERE status = 'done')::int AS done
    FROM reminders
  `;

  const mediaRows = await sql`
    SELECT COUNT(*)::int AS mediacount FROM mediafiles
  `;

  return NextResponse.json({
    items: rows,
    totalFiltered: Number(countRows[0]?.total || 0),
    stats: {
      total: Number(statsRows[0]?.total || 0),
      pending: Number(statsRows[0]?.pending || 0),
      sent: Number(statsRows[0]?.sent || 0),
      done: Number(statsRows[0]?.done || 0),
      mediaCount: Number(mediaRows[0]?.mediacount || 0),
    },
  });
}

export async function POST(req: NextRequest) {
  if (!(await isDashboardAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as {
    title?: string;
    message?: string;
    remindat?: string;
  };

  const title = (body.title || "").trim();
  const message = (body.message || "").trim();
  const remindatRaw = (body.remindat || "").trim();

  if (!title || !message || !remindatRaw) {
    return NextResponse.json(
      { error: "Judul, pesan, dan waktu pengingat wajib diisi." },
      { status: 400 }
    );
  }

  const remindDate = new Date(remindatRaw);
  if (Number.isNaN(remindDate.getTime())) {
    return NextResponse.json(
      { error: "Format waktu pengingat tidak valid." },
      { status: 400 }
    );
  }

  await ensureDatabaseSchema();
  const sql = getSql();
  const code = await generateReminderCode();

  const inserted = await sql`
    INSERT INTO reminders (code, title, message, remindat, status)
    VALUES (${code}, ${title.slice(0, 255)}, ${message}, ${remindDate.toISOString()}, 'pending')
    RETURNING *
  `;

  return NextResponse.json({ item: inserted[0] }, { status: 201 });
}
