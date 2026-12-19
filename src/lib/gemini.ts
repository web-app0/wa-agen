/**
 * Layanan Google Gemini AI (Free Tier) untuk tanya-jawab, baca foto,
 * dan ekstraksi jadwal pengingat otomatis dalam zona waktu Asia/Jakarta.
 */

export interface GeminiAssistantResult {
  intent: "reminder" | "chat";
  reply: string;
  reminder: {
    title: string;
    message: string;
    remindAtIso: string;
  } | null;
}

export interface ChatHistoryItem {
  role: "user" | "model";
  content: string;
}

function getJakartaNowFormatted(): string {
  const now = new Date();
  const formatted = now.toLocaleString("sv-SE", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const dayName = now.toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
  });
  return `${formatted.replace(" ", "T")}+07:00 (Hari: ${dayName})`;
}

export async function processUserMessage(params: {
  text: string;
  imageBuffer?: Buffer;
  imageMimeType?: string;
  hasVideo?: boolean;
  chatHistory: ChatHistoryItem[];
}): Promise<GeminiAssistantResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY belum diatur.");
  }

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const nowJakarta = getJakartaNowFormatted();

  const systemInstruction = `Kamu adalah Asisten AI Pribadi & Pengingat Pintar di WhatsApp milik pengguna tunggal.
Waktu saat ini di zona Asia/Jakarta (WIB): ${nowJakarta}.

Tugasmu:
1. Analisis pesan pengguna (dan foto jika ada).
2. Tentukan apakah pengguna ingin MEMBUAT PENGINGAT JADWAL ("reminder") atau hanya TANYA JAWAB / OBROLAN BIASA ("chat").
3. Jika "reminder":
   - Ekstrak judul singkat tugas ("title", maksimal 80 karakter).
   - Ekstrak detail pesan pengingat ("message") yang jelas (termasuk informasi penting dari foto jika ada foto yang dikirim).
   - Hitung waktu target "remindAtIso" dalam format ISO 8601 lengkap dengan offset +07:00 (contoh: "2026-12-25T09:00:00+07:00").
   - Jika pengguna hanya menyebut tanggal tanpa jam, gunakan default jam "08:00:00+07:00".
   - Buat balasan konfirmasi ramah dalam bahasa Indonesia di field "reply".
4. Jika "chat":
   - Jawab pertanyaan pengguna dengan akurat, ringkas, ramah, dan mudah dibaca di layar HP WhatsApp.
   - Set "reminder" menjadi null.

Kembalikan HANYA JSON valid dengan struktur:
{
  "intent": "reminder" | "chat",
  "reply": "string",
  "reminder": {
    "title": "string",
    "message": "string",
    "remindAtIso": "YYYY-MM-DDTHH:mm:ss+07:00"
  } | null
}`;

  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> =
    params.chatHistory.slice(-6).map((item) => ({
      role: item.role,
      parts: [{ text: item.content }],
    }));

  const currentParts: Array<Record<string, unknown>> = [];
  if (params.imageBuffer && params.imageMimeType?.startsWith("image/")) {
    currentParts.push({
      inlineData: {
        mimeType: params.imageMimeType,
        data: params.imageBuffer.toString("base64"),
      },
    });
  }

  const userPrompt = params.hasVideo
    ? `[Pengguna melampirkan sebuah video] ${params.text || "Simpan video ini."}`
    : params.text || "Tolong lihat dan jelaskan isi gambar ini.";

  currentParts.push({ text: userPrompt });
  contents.push({ role: "user", parts: currentParts });

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.3,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API Error: ${errText}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";

  try {
    const parsed = JSON.parse(rawText) as GeminiAssistantResult;
    if (parsed.intent === "reminder" && parsed.reminder?.remindAtIso) {
      return parsed;
    }
    return {
      intent: "chat",
      reply: parsed.reply || "Maaf, saya belum menangkap maksudnya. Bisa diulangi?",
      reminder: null,
    };
  } catch {
    return {
      intent: "chat",
      reply: rawText,
      reminder: null,
    };
  }
}
