// Поиск для быстрой команды (Ctrl+K): слова в любом порядке, начало слова важнее середины,
// «rfhlbj» в английской раскладке — это «кардио», и наоборот.

const EN = "`qwertyuiop[]asdfghjkl;'zxcvbnm,.";
const RU = "ёйцукенгшщзхъфывапролджэячсмитьбю";
const swap = (s: string, from: string, to: string) => [...s].map((c) => to[from.indexOf(c)] ?? c).join("");

const flat = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Что искать: как набрано и то же в другой раскладке. */
export function queryOf(q: string): string[][] {
  const t = q.toLowerCase().trim();
  if (!t) return [];
  const other = /[а-яё]/.test(t) ? swap(t, RU, EN) : swap(t, EN, RU);
  return [words(flat(t)), words(flat(other))].filter((w) => w.length);
}

/** 0 — не подходит. main — название, rest — всё остальное (исполнитель, альбом, синонимы). */
export function scoreOf(query: string[][], main: string, rest = ""): number {
  const m = flat(main);
  const r = flat(rest);
  const mw = words(m);
  const rw = words(r);
  let best = 0;
  query.forEach((q, i) => {
    let sum = 0;
    for (const w of q) {
      const s = mw[0]?.startsWith(w) ? 10 : mw.some((x) => x.startsWith(w)) ? 8 : rw.some((x) => x.startsWith(w)) ? 5 : w.length > 2 && m.includes(w) ? 3 : w.length > 2 && r.includes(w) ? 2 : 0;
      if (!s) return;
      sum += s;
    }
    sum /= q.length;
    if (words(m).join(" ") === q.join(" ")) sum += 6; // точное совпадение
    // раскладка «как набрано» важнее угаданной
    best = Math.max(best, sum - i * 0.5);
  });
  return best;
}
