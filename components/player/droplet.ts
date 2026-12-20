"use client";
// Нижняя плашка на телефоне ведёт себя как капля: листают — отрывается от меню, доехал новый трек — прилипает и сливается.
// Плашка и меню — одно стекло (.plate), поэтому меняем его контур (clip-path), а не двигаем два куска.

/** Запас над плашкой, куда она поднимается */
const ROOM = 32;
const LIFT = 22;
const R = 22;
/** На этой доле отрыва перемычка рвётся */
const SNAP = 0.8;

interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
}
const n = (v: number) => v.toFixed(1);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Плашка сама по себе; tail — хвостик от порванной перемычки: где, какой высоты и с какой стороны */
function rounded({ l, r, t, b }: Box, tail?: { x: number; h: number; side: "top" | "bottom" }) {
  const M = 44;
  const x = tail ? Math.min(r - R - M, Math.max(l + R + M, tail.x)) : 0;
  // d — куда идёт линия: по верху вправо, по низу влево
  const bump = (y: number, tip: number, d: 1 | -1) =>
    `L${n(x - d * M)} ${n(y)}C${n(x - d * M * 0.4)} ${n(y)} ${n(x - d * M * 0.28)} ${n(tip)} ${n(x)} ${n(tip)}S${n(x + d * M * 0.4)} ${n(y)} ${n(x + d * M)} ${n(y)}`;
  const top = tail?.side === "top" ? bump(t, t - tail.h, 1) : "";
  const low = tail?.side === "bottom" ? bump(b, b + tail.h, -1) : "";
  return `M${n(l + R)} ${n(t)}${top}H${n(r - R)}Q${n(r)} ${n(t)} ${n(r)} ${n(t + R)}V${n(b - R)}Q${n(r)} ${n(b)} ${n(r - R)} ${n(b)}${low}H${n(l + R)}Q${n(l)} ${n(b)} ${n(l)} ${n(b - R)}V${n(t + R)}Q${n(l)} ${n(t)} ${n(l + R)} ${n(t)}Z`;
}

/** Плашка и меню, соединённые перемычкой; k: 1 — одно целое, 0 — тонкая шейка перед разрывом */
function joined(card: Box, nav: Box, k: number) {
  const lo = Math.max(card.l, nav.l);
  const hi = Math.min(card.r, nav.r);
  const c = (lo + hi) / 2;
  const wl = mix(c - 7, lo, k);
  const wr = mix(c + 7, hi, k);
  const mid = (card.b + nav.t) / 2;
  // край перемычки от стенки (x) до талии (w): скруглённый угол, ровный низ и мягкий изгиб; s — куда внутрь, up — где сама стенка
  const bend = (x: number, w: number, y: number, s: 1 | -1, up: 1 | -1) => {
    const d = Math.max(0, (w - x) * s);
    const q = Math.min(R, d / 2);
    const m = Math.min(76, d - q);
    return { wall: [x, y + up * q], corner: [x, y], flat: [x + s * q, y], turn: [w - s * m, y], pull: [w - s * m * 0.36, y], waist: [w, mid] };
  };
  const p = (v: number[]) => `${n(v[0])} ${n(v[1])}`;
  const down = (e: ReturnType<typeof bend>) => `L${p(e.wall)}Q${p(e.corner)} ${p(e.flat)}L${p(e.turn)}C${p(e.pull)} ${p([e.waist[0], mix(e.turn[1], mid, 0.2)])} ${p(e.waist)}`;
  const out = (e: ReturnType<typeof bend>) => `C${p([e.waist[0], mix(e.turn[1], mid, 0.2)])} ${p(e.pull)} ${p(e.turn)}L${p(e.flat)}Q${p(e.corner)} ${p(e.wall)}`;
  return (
    `M${n(card.l + R)} ${n(card.t)}H${n(card.r - R)}Q${n(card.r)} ${n(card.t)} ${n(card.r)} ${n(card.t + R)}` +
    down(bend(card.r, wr, card.b, -1, -1)) +
    out(bend(nav.r, wr, nav.t, -1, 1)) +
    `V${n(nav.b - R)}Q${n(nav.r)} ${n(nav.b)} ${n(nav.r - R)} ${n(nav.b)}H${n(nav.l + R)}Q${n(nav.l)} ${n(nav.b)} ${n(nav.l)} ${n(nav.b - R)}` +
    down(bend(nav.l, wl, nav.t, 1, 1)) +
    out(bend(card.l, wl, card.b, 1, -1)) +
    `V${n(card.t + R)}Q${n(card.l)} ${n(card.t)} ${n(card.l + R)} ${n(card.t)}Z`
  );
}

let live = false;
/** Лента доезжает сама. Ведём её отсюда, а не CSS-переходом: он обгонял бы контур на кадр */
let ride: { el: HTMLElement; from: number; to: number; at: number } | null = null;
const RIDE = 340;

export const shiftOf = (el: HTMLElement) => new DOMMatrix(getComputedStyle(el).transform).m41;

/** Довезти ленту до x вместе с каплей; false — капли сейчас нет, двигайте сами */
export function rideTo(el: HTMLElement, x: number) {
  if (!live) return false;
  ride = { el, from: shiftOf(el), to: x, at: performance.now() };
  el.style.transition = "none";
  return true;
}
export const riding = (el: HTMLElement | null) => ride?.el === el && !!el;
/** Палец снова ведёт ленту */
export const stopRide = () => (ride = null);

/**
 * Запустить каплю. root — лента треков, strip — её подвижная часть.
 * Дальше всё само, отпустили палец или нет: следит за лентой и выключается, когда плашка снова срослась с меню.
 */
export function startDroplet(root: HTMLElement, strip: HTMLElement) {
  const plate = document.getElementById("dock-plate");
  const line = plate?.querySelector("path");
  // на боку трек и вкладки в одной строке — отрываться нечему
  if (live || !plate || !line || matchMedia("(prefers-reduced-motion: reduce), (orientation: landscape) and (max-height: 500px)").matches) return;
  if (root.closest("[data-dock-hidden], [data-fullscreen]")) return;
  live = true;
  let p = 0; // 0 — срослись, 1 — оторвана
  let v = 0;
  let was = performance.now();
  const began = was;
  plate.dataset.drop = "";
  root.dataset.drop = "";

  const stop = () => {
    live = false;
    ride = null;
    // высота плашки умеет меняться плавно — здесь это было бы видно как рывок
    plate.style.transition = "none";
    delete plate.dataset.drop;
    void plate.offsetHeight;
    plate.style.transition = "";
    delete root.dataset.drop;
    plate.style.clipPath = "";
    root.style.transform = "";
    root.style.removeProperty("--drop-r");
  };
  const frame = (now: number) => {
    const w = strip.offsetWidth;
    if (!w || !root.isConnected || root.closest("[data-dock-hidden], [data-fullscreen]")) return stop();
    if (ride?.el === strip) {
      const k = Math.min(1, Math.max(0, (now - ride.at) / RIDE));
      strip.style.transform = `translate3d(${ride.from + (ride.to - ride.from) * (1 - (1 - k) ** 3)}px, 0, 0)`;
      if (k === 1) ride = null;
    }
    const x = shiftOf(strip);
    const left = (window.innerWidth - w) / 2;
    const step = (w + window.innerWidth) / 2;
    const at = [...strip.children].map((c) => x + (c.getAttribute("data-at") === "next" ? step : c.getAttribute("data-at") === "prev" ? -step : 0));
    const near = at.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a), at[0] ?? 0);

    // перемычка тянется вместе с пальцем: чем дальше ближняя плашка от своего места, тем выше она над меню
    const far = Math.min(1, Math.max(0, (Math.abs(near) - 4) / 100));
    const to = far * far * (3 - 2 * far);
    // пружина мелкими шагами: и на медленном кадре не разлетится
    let dt = Math.min(0.05, (now - was) / 1000);
    was = now;
    for (; dt > 0; dt -= 0.004) {
      const h = Math.min(0.004, dt);
      v += ((to - p) * 210 - v * 13) * h;
      p = Math.max(-0.14, p + v * h); // с отскоком: плашка чуть вдавливается в меню и покачивается
    }
    if (to < 0.001 && Math.abs(p) < 0.004 && Math.abs(v) < 0.05 && Math.abs(near) < 0.5 && now - began > 120) return stop();

    const lift = LIFT * p;
    const H = plate.offsetHeight;
    const cardH = root.offsetHeight;
    const nav: Box = { l: left, r: left + w, t: ROOM + cardH, b: H };
    const cards = at.map((d) => ({ d, l: left + d, r: left + d + w, t: ROOM - lift, b: ROOM + cardH - lift }));
    const k = Math.min(1, Math.max(0, 1 - p / SNAP)) ** 2.6;
    // хвостики: у самого разрыва почти касаются, потом втягиваются
    const tail = Math.max(0, Math.min(1, (1.02 - p) / (1.02 - SNAP))) * (lift / 2 - 1);
    let path = "";
    let stuck = false;
    let seam: number | null = null;
    for (const c of cards) {
      if (c.r < 0 || c.l > window.innerWidth) continue;
      const common = Math.min(c.r, nav.r) - Math.max(c.l, nav.l);
      const mine = !stuck && c.d === near && common > 160;
      if (mine && p < SNAP) {
        // прижались с отскоком: низ плашки не должен зайти за верх меню
        path += joined({ ...c, b: Math.min(c.b, nav.t) }, nav, k);
        stuck = true;
      } else if (mine && tail > 0.3) {
        seam = (Math.min(c.r, nav.r) + Math.max(c.l, nav.l)) / 2;
        path += rounded(c, { x: seam, h: tail, side: "bottom" });
      } else path += rounded(c);
    }
    if (!stuck) path += rounded(nav, seam == null ? undefined : { x: seam, h: tail, side: "top" });
    plate.style.clipPath = `path("${path}")`;
    line.setAttribute("d", path);
    root.style.transform = `translateY(${n(-lift)}px)`;
    root.style.setProperty("--drop-r", `${n(R * Math.min(1, Math.max(0, p * 1.4)))}px`);
    requestAnimationFrame(frame);
  };
  frame(was);
}
