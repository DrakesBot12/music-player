/** Русское склонение по числу: plural(1, "трек", "трека", "треков") → «трек». */
export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** «1 трек», «3 трека», «12 треков». */
export const nTracks = (n: number) => `${n} ${plural(n, "трек", "трека", "треков")}`;
