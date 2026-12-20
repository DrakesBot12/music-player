"use client";
import { useEffect } from "react";
import { lensMaps } from "@/lib/glass/lens";
import ui from "../ui/ui.module.css";
import panels from "../panels/panels.module.css";
import player from "../player/player.module.css";
import fs from "../player/fullscreen.module.css";
import shell from "../shell/layout/shell.module.css";
import intro from "../shell/start/intro.module.css";

/** Все стеклянные плашки сайта: плеер, меню, окна, панели, тосты, кнопки на главной и на обложке. */
const SELECTOR = [
  ui.menu,
  ui.modal,
  panels.drawer,
  player.queue,
  player.pill,
  player.mini,
  player.volPop,
  player.gb,
  fs.cc,
  shell.toast,
  shell.gateCard,
  shell.plate,
  intro.points,
]
  .filter(Boolean)
  .map((c) => "." + c)
  .concat("[data-lg-glass]")
  .join(",");
/** Эти уже нарисованы шейдером (shaderGlass) — свой фильтр им не нужен. */
const DRAWN = "[data-lg] [data-lg-glass]";

const SVG = "http://www.w3.org/2000/svg";
/** Хроматическая аберрация: синий отклоняется сильнее красного */
const CHROMA = [1, 1.05, 1.1];
const CHANNEL = ["1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0", "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"];

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  parent?.appendChild(n);
  return n;
}

/**
 * SVG-фильтр линзы под размер плашки. Кромка преломляет ЧЁТКИЙ фон по трём каналам (радужная кромка),
 * середина — матовая (размытие blur px), между ними плавный переход по маске фаски; сверху слабый отсвет.
 * Если размыть всё до преломления, сдвинутое пятно выглядит тем же пятном — линзы не видно.
 */
function buildFilter(id: string, w: number, h: number, r: number, blur: number) {
  const m = lensMaps(w, h, r);
  const f = el("filter", { id, x: 0, y: 0, width: w, height: h, filterUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" });
  el("feGaussianBlur", { in: "SourceGraphic", stdDeviation: blur, edgeMode: "duplicate", result: "frost" }, f);
  el("feImage", { href: m.disp, x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", result: "map" }, f);
  CHROMA.forEach((c, i) => {
    el("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: Math.round(m.scale * c), xChannelSelector: "R", yChannelSelector: "G", result: `d${i}` }, f);
    el("feColorMatrix", { in: `d${i}`, type: "matrix", values: CHANNEL[i], result: `c${i}` }, f);
  });
  el("feBlend", { in: "c0", in2: "c1", mode: "screen", result: "rg" }, f);
  el("feBlend", { in: "rg", in2: "c2", mode: "screen", result: "rgb" }, f);
  el("feImage", { href: m.mask, x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", result: "mask" }, f);
  el("feComposite", { in: "rgb", in2: "mask", operator: "in", result: "edge" }, f);
  el("feComposite", { in: "edge", in2: "frost", operator: "over", result: "glass" }, f);
  el("feImage", { href: m.spec, x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", result: "spec" }, f);
  el("feComposite", { in: "spec", in2: "glass", operator: "over" }, f);
  return f;
}

function radiusOf(node: HTMLElement, w: number, h: number) {
  const v = getComputedStyle(node).borderTopLeftRadius;
  const n = parseFloat(v) || 0;
  return v.endsWith("%") ? (Math.min(w, h) * n) / 100 : n;
}

/**
 * Преломление «жидкого стекла» (Chrome и Edge): каждой стеклянной плашке — свой фильтр
 * под её размер и скругление, иначе фаска растянется. Фильтры общие для одинаковых плашек.
 */
export function LiquidGlass() {
  useEffect(() => {
    const svg = el("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0;pointer-events:none" });
    const defs = el("defs", {}, svg);
    document.body.appendChild(svg);
    const filters = new Map<string, { id: string; node: SVGFilterElement }>();
    const keyOf = new WeakMap<HTMLElement, string>();
    const tracked = new Set<HTMLElement>();
    let seq = 0;
    let raf = 0;
    /** Плашка меняет размер (анимация, край окна): линзу строим, когда размер устоялся */
    let settle: ReturnType<typeof setTimeout> | null = null;
    let settled = false;

    let blurWas = "";
    const scan = () => {
      raf = 0;
      // размытие — по виду стекла (матовое / прозрачное / тёмное); сменился вид — фильтры заново
      const blur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--lg-blur")) || 12;
      if (String(blur) !== blurWas) {
        blurWas = String(blur);
        filters.forEach((f) => f.node.remove());
        filters.clear();
      }
      const force = settled;
      settled = false;
      let waiting = false;
      const used = new Set<string>();
      const now = new Set<HTMLElement>();
      document.querySelectorAll<HTMLElement>(SELECTOR).forEach((node) => {
        const w = node.offsetWidth;
        const h = node.offsetHeight;
        if (w < 12 || h < 12 || node.matches(DRAWN)) return;
        now.add(node);
        if (!tracked.has(node)) ro.observe(node);
        let key = keyOf.get(node);
        if (!key || !key.startsWith(`${w}x${h}r`)) {
          const next = `${w}x${h}r${Math.round(radiusOf(node, w, h))}`;
          if (key && !filters.has(next) && !force) {
            // пока едет — обычное матовое стекло без линзы: карты на каждый кадр — это рывки
            node.style.removeProperty("--glass-filter");
            waiting = true;
            return;
          }
          key = next;
          keyOf.set(node, key);
        }
        used.add(key);
        let f = filters.get(key);
        if (!f) {
          const [, rr] = key.split("r");
          const id = `lira-lg-${++seq}`;
          f = { id, node: buildFilter(id, w, h, Number(rr), blur) };
          defs.appendChild(f.node);
          filters.set(key, f);
        }
        const want = `url(#${f.id}) var(--glass-post)`;
        if (node.style.getPropertyValue("--glass-filter") !== want) node.style.setProperty("--glass-filter", want);
      });
      for (const node of tracked) if (!now.has(node)) ro.unobserve(node);
      tracked.clear();
      now.forEach((n) => tracked.add(n));
      if (waiting) {
        if (settle) clearTimeout(settle);
        settle = setTimeout(() => {
          settle = null;
          settled = true;
          schedule();
        }, 150);
      }
      // лишние фильтры (плашки закрылись) — убираем, держим не больше 24
      if (filters.size > 24)
        for (const [k, f] of filters)
          if (!used.has(k)) {
            f.node.remove();
            filters.delete(k);
          }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(scan);
    };
    const ro = new ResizeObserver(schedule);
    const mo = new MutationObserver(schedule);
    // data-lg — шейдерное стекло включилось или выключилось
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-lg"] });
    const moRoot = new MutationObserver(schedule);
    moRoot.observe(document.documentElement, { attributes: true, attributeFilter: ["data-liquid"] });
    window.addEventListener("resize", schedule);
    schedule();

    return () => {
      cancelAnimationFrame(raf);
      if (settle) clearTimeout(settle);
      mo.disconnect();
      moRoot.disconnect();
      ro.disconnect();
      window.removeEventListener("resize", schedule);
      document.querySelectorAll<HTMLElement>(SELECTOR).forEach((n) => n.style.removeProperty("--glass-filter"));
      svg.remove();
    };
  }, []);
  return null;
}
