// Песни, которые удалили только с этого устройства: сами сюда больше не приедут.
const KEY = "lira:dropped";

export function readDropped(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export function saveDropped(ids: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // не запомнится — предложим забрать ещё раз
  }
}
