// Клиент локального помощника авторасшифровки (папка transcriber/, запускается на ПК).
// Протокол: POST /jobs (multipart: file, language, words) → {id}; GET /jobs/{id} → {status, progress, lrc, error}.

export interface TranscribeJob {
  status: "queued" | "running" | "done" | "error";
  progress: number; // 0–1
  lrc?: string;
  language?: string;
  error?: string;
}

/**
 * Адрес помощника: только этот компьютер. Настройка лежит в library.json, и чужая библиотека
 * могла бы подставить туда свой сервер — аудио уехало бы к нему.
 */
export function helperBase(raw: string): string {
  let u: URL | null = null;
  try {
    u = new URL(raw.trim());
  } catch {}
  if (!u || !/^https?:$/.test(u.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))
    throw new Error("Адрес помощника должен быть на этом компьютере, например http://127.0.0.1:8765 — проверьте Настройки");
  return u.origin;
}

export async function pingTranscriber(base: string): Promise<{ ok: boolean; model?: string; device?: string; ready?: boolean }> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(`${helperBase(base)}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return { ok: false };
    return { ok: true, ...(await res.json()) };
  } catch {
    return { ok: false };
  }
}

export async function transcribe(
  base: string,
  file: File,
  opts: { language?: string; words: boolean },
  onProgress: (p: number, status: string) => void,
): Promise<string> {
  base = helperBase(base);
  const fd = new FormData();
  fd.append("file", file, file.name);
  if (opts.language) fd.append("language", opts.language);
  fd.append("words", opts.words ? "1" : "0");
  const res = await fetch(`${base}/jobs`, { method: "POST", body: fd });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ? `Помощник: ${err.error}` : `Помощник ответил ${res.status}`);
  }
  const { id } = (await res.json()) as { id: string };
  // Обрыв связи терпим полминуты; если задания уже нет (помощник перезапустили) — сразу говорим.
  let misses = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    let st: TranscribeJob;
    try {
      const r = await fetch(`${base}/jobs/${id}`);
      if (r.status === 404) throw new Error("LOST");
      if (!r.ok) throw new Error(String(r.status));
      st = (await r.json()) as TranscribeJob;
      misses = 0;
    } catch (e) {
      if ((e as Error).message === "LOST") throw new Error("Помощник перезапустили, и расшифровка потерялась — запустите её ещё раз");
      if (++misses >= 30) throw new Error("Помощник перестал отвечать — проверьте, открыто ли его окно");
      continue;
    }
    if (st.status === "done") {
      if (st.lrc) return st.lrc;
      throw new Error("Помощник не нашёл в треке слов");
    }
    if (st.status === "error") throw new Error(st.error || "Ошибка расшифровки");
    if (st.status !== "queued" && st.status !== "running") throw new Error("Помощник ответил непонятно — обновите и перезапустите его");
    onProgress(Number.isFinite(st.progress) ? st.progress : 0, st.status);
  }
}
