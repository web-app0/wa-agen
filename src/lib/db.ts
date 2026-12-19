import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let sqlInstance: NeonQueryFunction<false, false> | null = null;
let schemaInitialized = false;

/**
 * Mengembalikan instance koneksi Neon SQL secara lazy agar aman saat build time.
 */
export function getSql(): NeonQueryFunction<false, false> {
  if (!sqlInstance) {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL belum diatur di Environment Variables.");
    }
    sqlInstance = neon(databaseUrl);
  }
  return sqlInstance;
}

/**
 * Safe Migration idempoten: membuat tabel jika belum ada tanpa menghapus data lama.
 * Nama tabel bebas underscore sesuai standar PRD: mediafiles, reminders, chatlogs.
 */
export async function ensureDatabaseSchema(): Promise<void> {
  if (schemaInitialized) return;
  const sql = getSql();

  await sql`
    CREATE TABLE IF NOT EXISTS mediafiles (
      id SERIAL PRIMARY KEY,
      drivefileid VARCHAR(255) NOT NULL,
      driveurl TEXT NOT NULL,
      mimetype VARCHAR(100) NOT NULL,
      filename VARCHAR(255) NOT NULL,
      createdat TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS reminders (
      id SERIAL PRIMARY KEY,
      code VARCHAR(30) UNIQUE NOT NULL,
      title VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      remindat TIMESTAMPTZ NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      mediaid INTEGER REFERENCES mediafiles(id) ON DELETE SET NULL,
      createdat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sentat TIMESTAMPTZ NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS chatlogs (
      id SERIAL PRIMARY KEY,
      role VARCHAR(20) NOT NULL,
      content TEXT NOT NULL,
      hasmedia BOOLEAN NOT NULL DEFAULT FALSE,
      createdat TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE INDEX IF NOT EXISTS idx_reminders_status_remindat
    ON reminders (status, remindat)
  `;

  schemaInitialized = true;
}

/**
 * Menghasilkan kode unik sekuensial otomatis format REM-YYYYMM-XXX
 * berdasarkan nilai MAX pada bulan berjalan (bukan count baris).
 */
export async function generateReminderCode(): Promise<string> {
  const sql = getSql();
  const nowJakarta = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Jakarta" })
  );
  const year = nowJakarta.getFullYear();
  const month = String(nowJakarta.getMonth() + 1).padStart(2, "0");
  const prefix = `REM-${year}${month}-`;

  const rows = await sql`
    SELECT code FROM reminders
    WHERE code LIKE ${prefix + "%"}
    ORDER BY code DESC
    LIMIT 1
  `;

  let nextNumber = 1;
  if (rows.length > 0 && typeof rows[0].code === "string") {
    const lastPart = rows[0].code.slice(prefix.length);
    const parsed = parseInt(lastPart, 10);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      nextNumber = parsed + 1;
    }
  }

  return `${prefix}${String(nextNumber).padStart(3, "0")}`;
}

export interface ReminderRecord {
  id: number;
  code: string;
  title: string;
  message: string;
  remindat: string;
  status: "pending" | "sent" | "done" | "failed";
  mediaid: number | null;
  createdat: string;
  sentat: string | null;
  drivefileid?: string | null;
  driveurl?: string | null;
  mimetype?: string | null;
  filename?: string | null;
}
