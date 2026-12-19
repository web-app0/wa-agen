import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  isDashboardAuthenticated,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";

export async function GET() {
  const authenticated = await isDashboardAuthenticated();
  return NextResponse.json({ authenticated });
}

export async function POST(req: NextRequest) {
  const body = (await req.json()) as { pin?: string };
  const expectedPin = process.env.DASHBOARD_PIN;

  if (!expectedPin) {
    return NextResponse.json(
      { error: "DASHBOARD_PIN belum dikonfigurasi di server." },
      { status: 500 }
    );
  }

  if (!body.pin || body.pin !== expectedPin) {
    return NextResponse.json({ error: "PIN salah." }, { status: 401 });
  }

  const token = createSessionToken(body.pin);
  const res = NextResponse.json({ authenticated: true });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7, // 7 hari
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}
