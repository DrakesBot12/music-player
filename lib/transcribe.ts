// Клиент локального помощника авторасшифровки (папка transcriber/, запускается на ПК).
// Протокол: POST /jobs (multipart: file, language, words) → {id}; GET /jobs/{id} → {status, progress, lrc, error}.

export interface TranscribeJob {
  status: "queued" | "running" | "done" | "error";
  progress: number; // 0–1
  lrc?: string;
  language?: string;
  error?: string;
}

export async function pingTranscriber(base: string): Promise<{ ok: boolean; model?: string; device?: string; ready?: boolean }> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(`${base}/health`, { signal: ctrl.signal });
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
  const fd = new FormData();
  fd.append("file", file, file.name);
  if (opts.language) fd.append("language", opts.language);
  fd.append("words", opts.words ? "1" : "0");
  const res = await fetch(`${base}/jobs`, { method: "POST", body: fd });
  if (!res.ok) throw new Error(`Помощник ответил ${res.status}`);
  const { id } = (await res.json()) as { id: string };
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    const st = (await (await fetch(`${base}/jobs/${id}`)).json()) as TranscribeJob;
    onProgress(st.progress, st.status);
    if (st.status === "done" && st.lrc) return st.lrc;
    if (st.status === "error") throw new Error(st.error || "Ошибка расшифровки");
  }
}
