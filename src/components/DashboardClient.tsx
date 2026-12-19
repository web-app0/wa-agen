"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { ReminderRecord } from "@/lib/db";

interface DashboardStats {
  total: number;
  pending: number;
  sent: number;
  done: number;
  mediaCount: number;
}

interface CacheEntry {
  items: ReminderRecord[];
  totalFiltered: number;
  stats: DashboardStats;
}

interface ToastState {
  id: number;
  message: string;
  type: "success" | "error";
}

const PAGE_LIMIT = 8;

function formatWib(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatusBadge({ status }: { status: ReminderRecord["status"] }) {
  const styles: Record<ReminderRecord["status"], string> = {
    pending: "bg-amber-50 text-amber-700 border-amber-200",
    sent: "bg-sky-50 text-sky-700 border-sky-200",
    done: "bg-emerald-50 text-emerald-700 border-emerald-200",
    failed: "bg-rose-50 text-rose-700 border-rose-200",
  };
  const labels: Record<ReminderRecord["status"], string> = {
    pending: "Menunggu",
    sent: "Terkirim",
    done: "Selesai",
    failed: "Gagal",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

export default function DashboardClient({
  initialAuthenticated,
}: {
  initialAuthenticated: boolean;
}) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [pinInput, setPinInput] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [items, setItems] = useState<ReminderRecord[]>([]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [stats, setStats] = useState<DashboardStats>({
    total: 0,
    pending: 0,
    sent: 0,
    done: 0,
    mediaCount: 0,
  });

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState<string>("");
  const [activeQuery, setActiveQuery] = useState<string>("");
  const [offset, setOffset] = useState<number>(0);
  const [loadingList, setLoadingList] = useState<boolean>(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newMessage, setNewMessage] = useState("");
  const [newRemindAt, setNewRemindAt] = useState("");
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const cacheRef = useRef<Map<string, CacheEntry>>(new Map());

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      const id = Date.now();
      setToast({ id, message, type });
      setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 3500);
    },
    []
  );

  const fetchReminders = useCallback(
    async (forceRefresh = false) => {
      if (!authenticated) return;
      const cacheKey = `${statusFilter}|${activeQuery}|${offset}`;
      if (!forceRefresh && cacheRef.current.has(cacheKey)) {
        const cached = cacheRef.current.get(cacheKey)!;
        setItems(cached.items);
        setTotalFiltered(cached.totalFiltered);
        setStats(cached.stats);
        return;
      }

      setLoadingList(true);
      try {
        const params = new URLSearchParams({
          status: statusFilter,
          q: activeQuery,
          limit: String(PAGE_LIMIT),
          offset: String(offset),
        });
        const res = await fetch(`/api/reminders?${params.toString()}`);
        if (res.status === 401) {
          setAuthenticated(false);
          return;
        }
        if (!res.ok) throw new Error("Gagal memuat data pengingat.");
        const data = (await res.json()) as CacheEntry;
        cacheRef.current.set(cacheKey, data);
        setItems(data.items);
        setTotalFiltered(data.totalFiltered);
        setStats(data.stats);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Terjadi kesalahan memuat data.",
          "error"
        );
      } finally {
        setLoadingList(false);
      }
    },
    [authenticated, statusFilter, activeQuery, offset, showToast]
  );

  useEffect(() => {
    if (authenticated) {
      void fetchReminders(false);
    }
  }, [authenticated, fetchReminders]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setAuthLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      if (!res.ok) {
        const errData = (await res.json()) as { error?: string };
        throw new Error(errData.error || "PIN tidak valid.");
      }
      setAuthenticated(true);
      setPinInput("");
      showToast("Berhasil masuk ke dashboard.");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Gagal masuk.",
        "error"
      );
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth", { method: "DELETE" });
    cacheRef.current.clear();
    setAuthenticated(false);
    showToast("Dashboard dikunci.");
  }

  async function handleCreateReminder(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newMessage.trim() || !newRemindAt) {
      showToast("Lengkapi semua kolom pengingat.", "error");
      return;
    }
    setSubmittingAdd(true);
    try {
      const isoWithOffset = new Date(newRemindAt).toISOString();
      const res = await fetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          message: newMessage.trim(),
          remindat: isoWithOffset,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json()) as { error?: string };
        throw new Error(errData.error || "Gagal menyimpan pengingat.");
      }
      cacheRef.current.clear();
      setShowAddModal(false);
      setNewTitle("");
      setNewMessage("");
      setNewRemindAt("");
      showToast("Pengingat baru berhasil ditambahkan.");
      await fetchReminders(true);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Gagal menambah pengingat.",
        "error"
      );
    } finally {
      setSubmittingAdd(false);
    }
  }

  async function handleMarkDone(id: number) {
    const previousItems = items;
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status: "done" } : item))
    );
    try {
      const res = await fetch(`/api/reminders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "done" }),
      });
      if (!res.ok) throw new Error("Gagal memperbarui status.");
      cacheRef.current.clear();
      showToast("Tugas ditandai selesai.");
      await fetchReminders(true);
    } catch (err) {
      setItems(previousItems);
      showToast(
        err instanceof Error ? err.message : "Gagal memperbarui status.",
        "error"
      );
    }
  }

  async function handleDelete(id: number) {
    const previousItems = items;
    setItems((prev) => prev.filter((item) => item.id !== id));
    setConfirmDeleteId(null);
    try {
      const res = await fetch(`/api/reminders/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Gagal menghapus pengingat.");
      cacheRef.current.clear();
      showToast("Pengingat dihapus.");
      await fetchReminders(true);
    } catch (err) {
      setItems(previousItems);
      showToast(
        err instanceof Error ? err.message : "Gagal menghapus pengingat.",
        "error"
      );
    }
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setOffset(0);
    setActiveQuery(searchInput.trim());
  }

  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_LIMIT));
  const currentPage = Math.floor(offset / PAGE_LIMIT) + 1;

  if (!authenticated) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.8}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"
              />
            </svg>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            WA Agen Pribadi
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Masukkan PIN pribadi untuk mengakses daftar pengingat dan arsip media Anda.
          </p>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="pin-input"
                className="block text-xs font-medium uppercase tracking-wider text-slate-600"
              >
                PIN Dashboard
              </label>
              <input
                id="pin-input"
                type="password"
                inputMode="numeric"
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Masukkan PIN..."
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 transition-all duration-200 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
            <button
              type="submit"
              disabled={authLoading}
              className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-all duration-200 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:opacity-50"
            >
              {authLoading ? "Memeriksa..." : "Buka Dashboard"}
            </button>
          </form>
        </div>

        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg transition-all ${
              toast.type === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-slate-200 bg-white text-slate-900"
            }`}
          >
            {toast.message}
          </div>
        )}
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </div>
            <div>
              <h1 className="text-sm font-semibold text-slate-900 sm:text-base">
                WA Agen Pribadi
              </h1>
              <p className="text-xs text-slate-500">
                Pengingat WhatsApp &amp; Asisten Gemini AI
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchReminders(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-all duration-200 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
            >
              <svg
                className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99"
                />
              </svg>
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-all duration-200 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
            >
              <svg
                className="h-3.5 w-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"
                />
              </svg>
              <span>Kunci</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Grid Kartu Ringkasan (2 kolom di HP, 4 kolom di Desktop) */}
        <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition-all duration-200 hover:border-slate-300">
            <p className="text-xs font-medium text-slate-500">Total Tugas</p>
            <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
              {stats.total}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition-all duration-200 hover:border-amber-300">
            <p className="text-xs font-medium text-slate-500">Menunggu Jadwal</p>
            <p className="mt-1.5 text-2xl font-semibold tracking-tight text-amber-600">
              {stats.pending}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition-all duration-200 hover:border-emerald-300">
            <p className="text-xs font-medium text-slate-500">
              Terkirim &amp; Selesai
            </p>
            <p className="mt-1.5 text-2xl font-semibold tracking-tight text-emerald-600">
              {stats.sent + stats.done}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition-all duration-200 hover:border-slate-300">
            <p className="text-xs font-medium text-slate-500">
              Media di Google Drive
            </p>
            <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
              {stats.mediaCount}
            </p>
          </div>
        </section>

        {/* Toolbar Pencarian, Filter & Tambah */}
        <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1">
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari kode, judul, atau isi tugas..."
                className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-3 pr-9 text-sm text-slate-900 transition-all duration-200 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Cari"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <svg
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"
                  />
                </svg>
              </button>
            </div>

            <select
              value={statusFilter}
              onChange={(e) => {
                setOffset(0);
                setStatusFilter(e.target.value);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="all">Semua Status</option>
              <option value="pending">Menunggu</option>
              <option value="sent">Terkirim</option>
              <option value="done">Selesai</option>
              <option value="failed">Gagal</option>
            </select>
          </form>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-all duration-200 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 4.5v15m7.5-7.5h-15"
              />
            </svg>
            <span>Tambah Pengingat</span>
          </button>
        </section>

        {/* Tabel Responsif */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 sm:text-xs">
                  <th className="px-3 py-3 sm:px-4">Kode</th>
                  <th className="px-3 py-3 sm:px-4">Tugas &amp; Catatan</th>
                  <th className="px-3 py-3 sm:px-4">Jadwal (WIB)</th>
                  <th className="px-3 py-3 sm:px-4">Status</th>
                  <th className="px-3 py-3 sm:px-4">Media</th>
                  <th className="px-3 py-3 text-right sm:px-4">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {loadingList && items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-10 text-center text-slate-500"
                    >
                      Memuat daftar pengingat...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-10 text-center text-slate-500"
                    >
                      Belum ada pengingat. Kirim foto atau pesan jadwal ke WhatsApp bot Anda untuk memulai.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr
                      key={item.id}
                      className="transition-colors duration-150 hover:bg-slate-50/80"
                    >
                      <td className="px-3 py-3.5 align-top font-mono text-[11px] font-medium text-slate-700 whitespace-nowrap sm:px-4 sm:text-xs">
                        {item.code}
                      </td>
                      <td className="px-3 py-3.5 align-top sm:px-4">
                        <p className="font-medium text-slate-900">
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-slate-600 leading-relaxed">
                          {item.message}
                        </p>
                      </td>
                      <td className="px-3 py-3.5 align-top text-slate-700 whitespace-nowrap sm:px-4">
                        {formatWib(item.remindat)}
                      </td>
                      <td className="px-3 py-3.5 align-top sm:px-4">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-3 py-3.5 align-top sm:px-4">
                        {item.driveurl ? (
                          <a
                            href={item.driveurl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                          >
                            <span>Drive</span>
                            <svg
                              className="h-3 w-3"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth={2}
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
                              />
                            </svg>
                          </a>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top text-right whitespace-nowrap sm:px-4">
                        <div className="inline-flex items-center gap-1.5">
                          {item.status !== "done" && (
                            <button
                              type="button"
                              data-id={item.id}
                              onClick={() => void handleMarkDone(item.id)}
                              title="Tandai Selesai"
                              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100"
                            >
                              Selesai
                            </button>
                          )}
                          <button
                            type="button"
                            data-id={item.id}
                            onClick={() => setConfirmDeleteId(item.id)}
                            title="Hapus"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/50 px-4 py-3 text-xs text-slate-600">
            <span>
              Halaman {currentPage} dari {totalPages} ({totalFiltered} data)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_LIMIT))}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={offset + PAGE_LIMIT >= totalFiltered}
                onClick={() => setOffset((prev) => prev + PAGE_LIMIT)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
              >
                Berikutnya
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Modal Tambah Pengingat */}
      {showAddModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-base font-semibold text-slate-900">
              Tambah Pengingat Manual
            </h2>
            <form onSubmit={handleCreateReminder} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Judul Tugas
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Misal: Bayar tagihan listrik"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Detail Pesan Pengingat
                </label>
                <textarea
                  rows={3}
                  required
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="Catatan lengkap yang akan dikirim ke WA Anda..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Jadwal Kirim (WIB)
                </label>
                <input
                  type="datetime-local"
                  required
                  value={newRemindAt}
                  onChange={(e) => setNewRemindAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingAdd}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {submittingAdd ? "Menyimpan..." : "Simpan Jadwal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Kustom */}
      {confirmDeleteId !== null && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="text-base font-semibold text-slate-900">
              Hapus Pengingat?
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Pengingat ini akan dihapus dari daftar jadwal Neon. File di Google Drive tetap aman.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(confirmDeleteId)}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification Kustom */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg transition-all ${
            toast.type === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-slate-200 bg-white text-slate-900"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
