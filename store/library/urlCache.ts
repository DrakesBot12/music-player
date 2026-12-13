"use client";
// Адреса файлов с диска живут, пока их не отзовёшь: помним, какие выдали.

export const coverUrls = new Map<string, string>();
export const thumbUrls = new Map<string, string>();
export const bgUrls = new Map<string, string>();
export const audioUrl: { id: string; url: string }[] = [];

export function revokeTrackUrls(id: string) {
  for (const m of [coverUrls, thumbUrls, bgUrls]) {
    for (const [k, u] of m) {
      if (k !== id && !k.startsWith(`thumb:${id}`)) continue;
      URL.revokeObjectURL(u);
      m.delete(k);
    }
  }
}
