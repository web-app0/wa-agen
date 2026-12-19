import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WA Agen Pribadi — Smart Reminder & AI",
  description:
    "Dashboard pribadi untuk memantau pengingat WhatsApp, arsip Google Drive, dan asisten AI Gemini.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen antialiased selection:bg-slate-900 selection:text-white">
        {children}
      </body>
    </html>
  );
}
