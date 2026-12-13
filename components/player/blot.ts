const n = (v: number) => v.toFixed(2);

export const dotPath = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0Z`;

/** Клякса: неровное пятно, потёки от него и оторвавшиеся капли. rnd — случайность с зерном, рисунок повторяется */
export function blotPath(rnd: () => number, x: number, y: number, size: number, count = 22, spikes = size > 1.6 ? 0.24 : 0.1) {
  const points: [number, number][] = [];
  let d = "";
  let was = false;
  for (let i = 0; i < count; i++) {
    const a = ((i + rnd() * 0.5) / count) * 2 * Math.PI;
    const spike: boolean = !was && rnd() < spikes;
    was = spike;
    const r = size * (spike ? 1.35 + rnd() * 0.9 : 0.78 + rnd() * 0.28);
    points.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    // от потёка оторвались капли
    if (spike) for (let k = 0, far = r; k < 2; k++) d += dotPath(x + Math.cos(a) * (far += size * (0.25 + rnd() * 0.6)), y + Math.sin(a) * far, size * (0.05 + rnd() * 0.12));
  }
  const mid = (i: number) => {
    const [p, q] = [points[i % count], points[(i + 1) % count]];
    return `${n((p[0] + q[0]) / 2)} ${n((p[1] + q[1]) / 2)}`;
  };
  return d + `M${mid(0)}` + points.map((_, i) => `Q${points[(i + 1) % count].map(n).join(" ")} ${mid(i + 1)}`).join("") + "Z";
}
