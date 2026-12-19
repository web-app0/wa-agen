import { NextRequest, NextResponse } from "next/server";
import { isDashboardAuthenticated } from "@/lib/auth";
import { ensureDatabaseSchema, getSql } from "@/lib/db";

const ALLOWED_STATUSES = new Set(["pending", "sent", "done", "failed"]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isDashboardAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "ID tidak valid." }, { status: 400 });
  }

  const body = (await req.json()) as {
    status?: string;
    title?: string;
    message?: string;
  };

  if (body.status && !ALLOWED_STATUSES.has(body.status)) {
    return NextResponse.json({ error: "Status tidak valid." }, { status: 400 });
  }

  await ensureDatabaseSchema();
  const sql = getSql();

  const updated = await sql`
    UPDATE reminders
    SET
      status = COALESCE(${body.status || null}, status),
      title = COALESCE(${body.title ? body.title.trim().slice(0, 255) : null}, title),
      message = COALESCE(${body.message ? body.message.trim() : null}, message)
    WHERE id = ${numericId}
    RETURNING *
  `;

  if (updated.length === 0) {
    return NextResponse.json(
      { error: "Pengingat tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json({ item: updated[0] });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isDashboardAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "ID tidak valid." }, { status: 400 });
  }

  await ensureDatabaseSchema();
  const sql = getSql();

  const deleted = await sql`
    DELETE FROM reminders WHERE id = ${numericId} RETURNING id
  `;

  if (deleted.length === 0) {
    return NextResponse.json(
      { error: "Pengingat tidak ditemukan." },
      { status: 404 }
    );
  }

  return NextResponse.json({ deletedId: numericId });
}
