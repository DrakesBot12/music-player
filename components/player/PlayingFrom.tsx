"use client";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { run } from "@/store/player/run";
import { useWave } from "@/store/wave";
import { waveSummary } from "../wave/WaveTuner";
import type { Playlist } from "@/lib/types";
import s from "./fullscreen.module.css";

const PAGES: Record<string, string> = {
  "/liked/": "Мне нравится",
  "/library/": "Все треки",
  "/search/": "Поиск",
  "/history/": "История",
  "/year/": "Итоги года",
};

/** Адрес страницы, с которой включили музыку, — словами; не адрес — уже готовая подпись */
function nameOf(from: string | null, playlists: Playlist[]): string | null {
  if (!from?.startsWith("/")) return from;
  const { pathname, searchParams: q } = new URL(from, "http://x");
  const name = q.get("name");
  if (pathname === "/album/" && name) return `Альбом «${name}»`;
  if (pathname === "/artist/" && name) return `Исполнитель: ${name}`;
  if (pathname === "/playlist/") {
    const p = playlists.find((x) => x.id === q.get("id"));
    return p ? `${p.kind === "album" ? "Альбом" : "Плейлист"} «${p.name}»` : null;
  }
  return PAGES[pathname] ?? null;
}

/** Телефон: вверху плеера — откуда играет музыка, как в ЯМ */
export function PlayingFrom() {
  const wave = usePlayer((p) => p.wave);
  const from = usePlayer((p) => p.from);
  const id = usePlayer((p) => p.currentId());
  const tuned = waveSummary(useWave((w) => w.settings));
  const playlists = useLibrary((l) => l.data.playlists);
  const text = wave
    ? `Моя волна${tuned ? `: ${tuned}` : ""}`
    : // список доиграл, дальше плеер сам подбирает похожее
      id && run.wavePicks.has(id)
      ? "Похожие треки"
      : (nameOf(from, playlists) ?? "Сейчас играет");
  return <span className={s.from}>{text}</span>;
}
