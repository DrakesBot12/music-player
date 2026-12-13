// «Моя волна»: какой трек сыграть следующим. Чистые функции — без интерфейса и хранилищ.
import type { Track } from "../types";
import type { StatEvent } from "../stats/events";
import { artistKey, splitArtists } from "../artists";
import { soundGap, soundOf, tagsOf } from "./learn";
import { TAGS, type TagGroup, type TagId } from "./tags";

/** Любимое — лайки и частое; незнакомое — почти не звучало; забытое — когда-то любили, но давно не включали */
export type Character = "loved" | "fresh" | "forgotten";
export interface WaveSettings {
  when: TagId | null;
  mood: TagId | null;
  genre: TagId | null;
  lang: TagId | null;
  character: Character | null;
}
export const NO_SETTINGS: WaveSettings = { when: null, mood: null, genre: null, lang: null, character: null };
export const isTuned = (w: WaveSettings) => Object.values(w).some(Boolean);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Под что играет волна — пишется в журнал как «страница», откуда включили: «wave:up,sport» */
export const contextOf = (w: WaveSettings) => `wave:${[w.mood, w.when].filter(Boolean).join(",")}`;
const contextTags = (src: string | undefined) => (src?.startsWith("wave:") ? src.slice(5).split(",").filter(Boolean) : []);

export interface Taste {
  /** Сколько раз дослушан за всё время */
  plays: Map<string, number>;
  /** Когда звучал в последний раз */
  last: Map<string, number>;
  /** Склонность включать трек в ЭТОМ настроении и занятии: пропуски вниз, дослушивания вверх */
  lean: Map<string, number>;
}

/**
 * Чему научило поведение. Пропуск считается только в той же обстановке, где он случился:
 * трек, который не пошёл на тренировке, не должен пропасть из вечера.
 */
export function learnTaste(events: StatEvent[], history: { id: string; at: number }[], w: WaveSettings): Taste {
  const now = [w.mood, w.when].filter(Boolean) as string[];
  const plays = new Map<string, number>();
  const last = new Map(history.map((h) => [h.id, h.at]));
  const lean = new Map<string, number>();
  for (const e of events) {
    if (e.e !== "play" || !e.end || e.end === "stop") continue;
    const done = e.end === "done" || (e.dur > 0 && e.sec > e.dur * 0.8);
    const skipped = !done && e.sec < Math.min(45, e.dur * 0.35 || 45);
    if (done) plays.set(e.track, (plays.get(e.track) ?? 0) + 1);
    if (e.sec > 20) last.set(e.track, Math.max(last.get(e.track) ?? 0, e.at));
    if (!done && !skipped) continue;
    const then = contextTags(e.src);
    const same = now.length ? now.filter((x) => then.includes(x)).length / now.length : then.length ? 0 : 1;
    if (!same) continue;
    // вчерашнее важнее прошлогоднего: вес вдвое меньше каждые 60 дней
    const fade = 0.5 ** ((Date.now() - e.at) / (60 * DAY));
    lean.set(e.track, (lean.get(e.track) ?? 0) + (done ? 0.12 : -0.45) * same * fade);
  }
  return { plays, last, lean };
}

/** Треки, подходящие под характер волны. Если таких совсем мало — берём ближайшие. */
function byCharacter(tracks: Track[], c: Character, taste: Taste, liked: Set<string>): Set<string> {
  const plays = (t: Track) => taste.plays.get(t.id) ?? 0;
  const last = (t: Track) => taste.last.get(t.id) ?? 0;
  const score = (t: Track) =>
    c === "loved"
      ? (liked.has(t.id) ? 1000 : 0) + plays(t)
      : c === "fresh"
        ? -plays(t) * 1000 - (last(t) ? 500 : 0) - (liked.has(t.id) ? 300 : 0)
        : (liked.has(t.id) || plays(t) > 1 ? 1e6 : 0) - (last(t) ? last(t) / HOUR : 0);
  const fits = (t: Track) =>
    c === "loved" ? liked.has(t.id) || plays(t) >= 3 : c === "fresh" ? !plays(t) && !last(t) : (liked.has(t.id) || plays(t) > 1) && Date.now() - last(t) > 14 * DAY;
  const fit = tracks.filter(fits);
  if (fit.length >= Math.min(20, tracks.length)) return new Set(fit.map((t) => t.id));
  return new Set([...tracks].sort((a, b) => score(b) - score(a)).slice(0, Math.max(20, fit.length)).map((t) => t.id));
}

export interface WaveInput {
  tracks: Track[];
  liked: string[];
  settings: WaveSettings;
  taste: Taste;
  /** Последние сыгранные и уже стоящие в очереди, новые — в конце */
  recent: string[];
}

/** Сколько треков подходит под настройки — показать в окне настройки. */
export function fitting(tracks: Track[], w: WaveSettings): Track[] {
  const tags = tagsOf(tracks);
  const need = [w.mood, w.when, w.genre, w.lang].filter((x): x is TagId => !!x);
  return tracks.filter((t) => need.every((id) => tags.get(t.id)!.includes(id)));
}

/** Столько точно подходящих и ещё не надоевших треков хватает, чтобы не разбавлять волну похожими */
const ENOUGH = 6;
/** Во сколько раз реже берём трек без нужной метки, если точных не хватает. Язык — строго. */
const MISS: Record<TagGroup, number> = { mood: 0.5, when: 0.5, genre: 0.05, lang: 0 };

/** Насколько наборы меток похожи, 0–1 (язык и жанр почти не в счёт: важно, под что трек) */
function alike(a: TagId[], b: TagId[]) {
  const w = (id: TagId) => (TAGS[id].group === "mood" ? 2 : TAGS[id].group === "when" ? 1 : 0.4);
  const sum = (xs: TagId[]) => xs.reduce((s, id) => s + w(id), 0);
  const both = sum(a.filter((id) => b.includes(id)));
  return both / (sum(a) + sum(b) - both || 1);
}

export function pickNext({ tracks, liked, settings: w, taste, recent }: WaveInput, rnd = Math.random): string | null {
  if (!tracks.length) return null;
  const tags = tagsOf(tracks);
  const likes = new Set(liked);
  const need = [w.mood, w.when, w.genre, w.lang].filter((x): x is TagId => !!x);
  const circle = w.character ? byCharacter(tracks, w.character, taste, likes) : null;
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const prev = recent.slice(-3).flatMap((id) => byId.get(id) ?? []);
  const prevArtists = prev.map((t) => splitArtists(t.artist).map(artistKey));
  const cur = prev.at(-1);
  const curSound = cur ? soundOf(cur) : null;
  // недавнее не повторяем, но в маленькой выборке — хотя бы не подряд
  const pool = tracks.filter((t) => (!circle || circle.has(t.id)) && need.every((id) => tags.get(t.id)!.includes(id)));
  const keep = Math.min(40, Math.floor((need.length || circle ? pool.length : tracks.length) * 0.6));
  const heard = new Set([...(keep ? recent.slice(-keep) : []), ...recent.slice(-1)]);

  const enough = pool.filter((t) => !heard.has(t.id)).length >= Math.min(ENOUGH, tracks.length);
  const fits = new Set(pool.map((t) => t.id));
  const models = pool.length ? pool : tracks.filter((t) => need.some((id) => tags.get(t.id)!.includes(id)));

  const now = Date.now();
  const weigh = (t: Track) => {
    if (heard.has(t.id)) return 0;
    const own = tags.get(t.id)!;
    let x = 1;
    if (!fits.has(t.id)) {
      if (enough) return 0;
      for (const id of need) if (!own.includes(id)) x *= MISS[TAGS[id].group];
      if (circle && !circle.has(t.id)) x *= 0.05;
      // не что попало, а ближайшее к тому, что подходит
      const near = models.reduce((m, p) => Math.max(m, alike(own, tags.get(p.id)!)), 0);
      x *= near ** 4;
      if (!x) return 0;
    }
    if (likes.has(t.id) && w.character !== "fresh") x *= 1.6;
    x *= Math.exp(Math.max(-2.5, Math.min(1, taste.lean.get(t.id) ?? 0)));
    // звучал час назад — почти не предлагаем, через сутки-другие снова можно
    const ago = now - (taste.last.get(t.id) ?? 0);
    x *= 0.05 + 0.95 * (1 - Math.exp(-ago / (30 * HOUR)));
    const artists = splitArtists(t.artist).map(artistKey);
    prevArtists.forEach((p, i) => {
      if (p.some((a) => artists.includes(a))) x *= i === prevArtists.length - 1 ? 0.3 : 0.6;
    });
    // переход без скачка: следующий звучит похоже на предыдущий
    const gap = soundGap(soundOf(t), curSound);
    if (gap != null) x *= 0.35 + 0.65 * Math.exp(-(gap * gap) / 8);
    if (cur) {
      const was = tags.get(cur.id)!;
      const shared = own.filter((id) => TAGS[id].group === "mood" && was.includes(id)).length;
      x *= 1 + 0.25 * shared;
    }
    return x;
  };
  let list = tracks.map((t) => ({ id: t.id, x: weigh(t) })).filter((c) => c.x > 0);
  // под настройки попал один-единственный трек, и он играет
  if (!list.length) list = (pool.length ? pool : tracks).filter((t) => t.id !== recent.at(-1)).map((t) => ({ id: t.id, x: 1 }));
  if (!list.length) return tracks[0].id;
  let r = rnd() * list.reduce((a, c) => a + c.x, 0);
  for (const c of list) if ((r -= c.x) <= 0) return c.id;
  return list[list.length - 1].id;
}
