// Хватит ли места. Точный остаток сайтам не сообщают — только оценку браузера,
// поэтому она может предупредить, но не может обещать, что место есть.

/** Меньше этого во время передачи — останавливаемся */
const FLOOR = 1e9;

/** null — браузер не говорит */
export async function freeSpace(): Promise<number | null> {
  const e = await navigator.storage?.estimate?.().catch(() => null);
  return e?.quota ? Math.max(0, e.quota - (e.usage ?? 0)) : null;
}

export class LowSpace extends Error {}

export async function checkSpace(size = 0) {
  const free = await freeSpace();
  if (free != null && free - size < FLOOR) throw new LowSpace("Место заканчивается");
}
