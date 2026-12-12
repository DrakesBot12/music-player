"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Track } from "@/lib/types";
import { getCoverUrl, getThumbUrl, getTrackColor, getTrackPalette, useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";

export function useCurrentTrack(): Track | null {
  const id = usePlayer((s) => s.queue[s.index]);
  return useLibrary((s) => (id ? s.byId[id] ?? null : null));
}

function useAsyncUrl(track: Track | null | undefined, fn: (t: Track) => Promise<string | null>) {
  const version = useLibrary((s) => s.version);
  const [url, setUrl] = useState<{ key: string; url: string | null } | null>(null);
  const key = track ? `${track.id}|${track.coverFile ?? ""}|${version}` : "";
  useEffect(() => {
    if (!track) return;
    let alive = true;
    fn(track).then((u) => alive && setUrl({ key, url: u }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return track && url?.key === key ? url.url : null;
}

export const useThumb = (t: Track | null | undefined) => useAsyncUrl(t, getThumbUrl);
export const useCover = (t: Track | null | undefined) => useAsyncUrl(t, getCoverUrl);

export function useTrackColor(t: Track | null | undefined): string {
  const [c, setC] = useState<{ id: string; color: string } | null>(null);
  const id = t?.id;
  const known = t?.color;
  useEffect(() => {
    if (!t || known) return;
    let alive = true;
    getTrackColor(t).then((color) => alive && setC({ id: t.id, color }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, known]);
  if (known) return known;
  return c && c.id === id ? c.color : "#2a2a2e";
}

/** Три цвета обложки для живого фона (пока считаются — средний цвет). */
export function useTrackPalette(t: Track | null | undefined): string[] {
  const color = useTrackColor(t);
  const [p, setP] = useState<{ id: string; colors: string[] } | null>(null);
  const id = t?.id;
  const known = t?.palette;
  useEffect(() => {
    if (!t || known?.length) return;
    let alive = true;
    getTrackPalette(t).then((colors) => alive && setP({ id: t.id, colors }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, known]);
  if (known?.length) return known;
  return p && p.id === id ? p.colors : [color];
}

export function useMediaQuery(q: string) {
  // Ответ верный уже в первом кадре: иначе телефон сначала рисовал бы вид для ПК.
  const subscribe = useCallback(
    (on: () => void) => {
      const mq = window.matchMedia(q);
      mq.addEventListener("change", on);
      return () => mq.removeEventListener("change", on);
    },
    [q],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(q).matches,
    () => false,
  );
}

/** Затемнить/смешать цвет для фона полноэкранного режима. */
export function shade(hex: string, factor: number): string {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  // приглушаем насыщенность, чтобы фон был спокойным, как в ЯМ
  const avg = (r + g + b) / 3;
  r = (r * 0.6 + avg * 0.4) * factor;
  g = (g * 0.6 + avg * 0.4) * factor;
  b = (b * 0.6 + avg * 0.4) * factor;
  const h = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function formatDur(t: number | undefined) {
  if (!t || !Number.isFinite(t)) return "0:00";
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
