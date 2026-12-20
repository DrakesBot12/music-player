// Новые треки: в фоне, по одному, измеряем звук и узнаём жанр — по ним угадываются метки.
// Общую библиотеку не трогаем: качать её целиком ради меток незачем.
import { getAudioFile, useLibrary } from "@/store/library";
import { lookupGenre } from "../online/search";
import { analyzeAudio } from "./analyze";
import { needsLookup } from "./learn";
import { idsOf, tagsFromText } from "./tags";

/** iTunes просит не чаще 20 запросов в минуту, а на трек уходит до двух */
const PAUSE = 7000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const GENRES = new Set(idsOf("genre"));

let running = false;
async function scanNewTracks() {
  if (running) return;
  running = true;
  const skip = new Set<string>();
  try {
    for (;;) {
      const { status, kind, tracks, importing } = useLibrary.getState();
      if (status !== "ready" || kind === "cloud" || document.hidden || importing) return;
      const t = tracks.find((x) => needsLookup(x) && !skip.has(x.id));
      if (!t) return;
      const file = t.tags?.f ? null : await getAudioFile(t).catch(() => null);
      const f = t.tags?.f ?? (file && (await analyzeAudio(file)));
      let g = t.tags?.g;
      let tried = true;
      if (!g) {
        try {
          const genre = await lookupGenre(t.title, t.artist);
          g = genre ? tagsFromText(genre).filter((x) => GENRES.has(x)) : undefined;
        } catch {
          tried = false; // нет сети — жанр узнаем в другой раз
        }
      }
      skip.add(t.id);
      const now = useLibrary.getState();
      const cur = now.byId[t.id];
      if (now.kind !== kind || !cur) return;
      if (f || g?.length || tried) void now.updateTrack(t.id, { tags: { ...cur.tags, ...(f ? { f } : {}), ...(g?.length ? { g } : {}), ...(tried ? { tried } : {}) } }, { auto: true });
      await sleep(PAUSE);
    }
  } finally {
    running = false;
  }
}

/** Следим за библиотекой: добавили треки — разберём, когда всё уляжется. */
export function watchNewTracks() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void scanNewTracks(), 15_000);
  };
  later();
  const off = useLibrary.subscribe((s, p) => (s.tracks.length !== p.tracks.length || s.status !== p.status) && later());
  document.addEventListener("visibilitychange", later);
  return () => {
    clearTimeout(timer);
    off();
    document.removeEventListener("visibilitychange", later);
  };
}
