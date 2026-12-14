// Хватит ли места. Точный остаток сайтам не сообщают — только оценку браузера,
// поэтому она может предупредить, но не может обещать, что место есть.

/** Сколько оставить телефону: когда свободного почти нет, тормозит вся система */
export const RESERVE = 3e9;
/** Меньше этого во время передачи — останавливаемся */
const FLOOR = 1e9;

/** null — браузер не говорит */
export async function freeSpace(): Promise<number | null> {
  const e = await navigator.storage?.estimate?.().catch(() => null);
  return e?.quota ? Math.max(0, e.quota - (e.usage ?? 0)) : null;
}

export class LowSpace extends Error {}

export async function checkSpace() {
  const free = await freeSpace();
  if (free != null && free < FLOOR) throw new LowSpace("Место заканчивается");
}

/** Где Лира складывала принятое в прошлый раз — чтобы продолжить туда же */
export const TARGET_KEY = "msc:receive";
