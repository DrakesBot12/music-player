"use client";
import { useEffect, useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";

type Lab = [number, number, number];

/** Кадры меша для стекла поверх него: после каждого кадра холст меша отдаётся подписчикам
 *  (его можно скопировать только сразу после отрисовки, пока браузер не вывел кадр). */
type MeshTap = (canvas: HTMLCanvasElement) => void;
const taps = new Map<string, Set<MeshTap>>();
const wantFrame = new Set<string>();
/** Разбудить цикл меша: на паузе и за краем экрана он спит */
const wakers = new Map<string, () => void>();
export function onMeshFrame(id: string, fn: MeshTap): () => void {
  let set = taps.get(id);
  if (!set) taps.set(id, (set = new Set()));
  set.add(fn);
  requestMeshFrame(id);
  return () => {
    set!.delete(fn);
  };
}
/** Попросить меш отрисовать кадр, даже если он на паузе (стеклу нужен свежий фон). */
export function requestMeshFrame(id: string) {
  wantFrame.add(id);
  wakers.get(id)?.();
}
type Tone = "dark" | "bright" | "own";

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return [80, 90, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

/** sRGB hex → OKLab: в нём смешиваем цвета, чтобы переходы не уходили в грязно-серый. */
function hexToLab(hex: string): Lab {
  const lin = (v: number) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const [R, G, B] = hexToRgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Детерминированный «случай» по числу: одинаковые цвета дают одинаковую сетку. */
function rnd(seed: number, k: number): number {
  const x = Math.sin(seed * 91.345 + k * 47.853 + 13.17) * 43758.5453;
  return x - Math.floor(x);
}
function seedOf(key: string): number {
  let h = 7;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 9973;
  return h;
}

interface MeshNode {
  ox: number;
  oy: number;
  ph1: number;
  ph2: number;
  f: number;
  /** второй цвет узла: узел всё время перетекает между col и col2 */
  col: Lab;
  col2: Lab;
  /** скорость и фаза перетекания цвета */
  fc: number;
  ph3: number;
}

/** Сетка 4×4: узлы — цвета обложки и немного тени, внутренние узлы чуть сдвинуты случайно. */
function buildMesh(colors: string[], tone: Tone): MeshNode[] {
  const seed = seedOf(colors.join(","));
  if (tone === "own") return meshOf(seed, ownShades(hexToLab(colors[0] ?? "#202024")), null, 0);
  const labs = (colors.length ? colors : ["#4d7cff"]).map(hexToLab);
  // совсем серые цвета обложки дают грязные пятна — берём цветные, если они есть;
  // если цветной всего один, добавляем следующий по насыщенности, чтобы фон не был одноцветным
  const chroma = (c: Lab) => Math.hypot(c[1], c[2]);
  const colorful = labs.filter((c) => chroma(c) >= 0.03);
  if (colorful.length === 1) {
    const next = labs.filter((c) => !colorful.includes(c)).sort((x, y) => chroma(y) - chroma(x))[0];
    if (next) colorful.push(next);
  }
  const pal = (colorful.length ? colorful : labs).map(([L, a, b]): Lab =>
    tone === "dark" ? [Math.min(0.5, Math.max(0.18, 0.16 + L * 0.38)), a * 1.1, b * 1.1] : [Math.min(0.62, Math.max(0.26, 0.22 + L * 0.45)), a * 1.1, b * 1.1],
  );
  const p0 = pal[0];
  const dark: Lab = tone === "dark" ? [0.12, p0[1] * 0.4, p0[2] * 0.4] : [0.2, p0[1] * 0.5, p0[2] * 0.5];
  return meshOf(seed, pal, dark, tone === "dark" ? 0.45 : 0.3);
}

/** Свой цвет: он сам, светлее, темнее и чуть другие оттенки — фон живой, но остаётся этого цвета */
function ownShades([L, a, b]: Lab): Lab[] {
  const tint = (l: number, deg: number): Lab => {
    const r = (deg * Math.PI) / 180;
    return [Math.min(1, Math.max(0.05, L + l)), a * Math.cos(r) - b * Math.sin(r), a * Math.sin(r) + b * Math.cos(r)];
  };
  return [tint(0, 0), tint(0.09, 14), tint(-0.12, -8), tint(-0.06, -16), tint(0.03, 8)];
}

/** Раскрасить сетку 4×4; dark — тень, её доля — darkShare */
function meshOf(seed: number, pal: Lab[], shadow: Lab | null, darkShare: number): MeshNode[] {
  const dark = shadow ?? pal[0];
  const nodes: MeshNode[] = [];
  for (let k = 0; k < 16; k++) {
    const pick = (a: number, b: number) => (rnd(seed, a + k) < darkShare ? dark : pal[Math.floor(rnd(seed, b + k) * pal.length) % pal.length]);
    const col = pick(60, 80);
    let col2 = pick(200, 220);
    // второй цвет — другой, иначе узлу нечего менять
    if (col2 === col) col2 = col === dark ? pal[k % pal.length] : pal.length > 1 ? pal[(pal.indexOf(col) + 1) % pal.length] : dark;
    nodes.push({
      ox: (rnd(seed, 100 + k) - 0.5) * 0.1,
      oy: (rnd(seed, 120 + k) - 0.5) * 0.1,
      ph1: rnd(seed, 140 + k) * Math.PI * 2,
      ph2: rnd(seed, 160 + k) * Math.PI * 2,
      f: 0.6 + rnd(seed, 180 + k) * 0.6,
      col,
      col2,
      fc: 0.25 + rnd(seed, 240 + k) * 0.35,
      ph3: rnd(seed, 260 + k) * Math.PI * 2,
    });
  }
  return nodes;
}

/** Веса Катмулла — Рома (форма) и B-сплайна (цвет — мягче). */
function wcr(t: number): number[] {
  const t2 = t * t;
  const t3 = t2 * t;
  return [-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1, -1.5 * t3 + 2 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2];
}
function wbs(t: number): number[] {
  const t2 = t * t;
  const t3 = t2 * t;
  const it = 1 - t;
  return [it * it * it / 6, (3 * t3 - 6 * t2 + 4) / 6, (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, t3 / 6];
}

const VS = `
attribute vec2 p;
attribute vec3 lab;
varying vec3 v;
void main() {
  v = lab;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;
const FS = `
precision highp float;
varying vec3 v;
uniform float grain;
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  float l1 = v.x + 0.3963377774 * v.y + 0.2158037573 * v.z;
  float m1 = v.x - 0.1055613458 * v.y - 0.0638541728 * v.z;
  float s1 = v.x - 0.0894841775 * v.y - 1.2914855480 * v.z;
  float l = l1 * l1 * l1, m = m1 * m1 * m1, s = s1 * s1 * s1;
  vec3 lin = vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
  vec3 rgb = toSrgb(lin);
  // Мягкий дизеринг: сумма двух хешей даёт треугольный шум (−1…1, чаще около 0) —
  // убирает ступеньки на плавных переходах, но не читается как зерно.
  vec2 p = floor(gl_FragCoord.xy);
  vec2 q = fract(p * vec2(0.1031, 0.1030));
  q += dot(q, q.yx + 33.33);
  vec2 r = fract((p + 17.0) * vec2(0.1031, 0.1030));
  r += dot(r, r.yx + 33.33);
  float n = fract((q.x + q.y) * q.x) + fract((r.x + r.y) * r.x) - 1.0;
  gl_FragColor = vec4(clamp(rgb + n * grain, 0.0, 1.0), 1.0);
}`;

/** Сколько клеток в сетке на сторону: достаточно для плавных кривых, дёшево для процессора. */
const G = 40;

/**
 * Меш-градиент на WebGL: 16 цветных узлов, между ними — плавные кривые.
 * Узлы медленно плывут (быстрее на громких местах), при смене трека сетка перетекает в новую.
 * Сетку считаем на процессоре (1,7 тыс. вершин), видеокарта только закрашивает треугольники.
 */
function MeshCanvas({ colors, intensity, tone, paused, onFail, tapId }: { colors: string[]; intensity: number; tone: Tone; paused: boolean; onFail: (lost?: boolean) => void; tapId?: string }) {
  const tapRef = useRef(tapId);
  useEffect(() => {
    tapRef.current = tapId;
  }, [tapId]);
  const ref = useRef<HTMLDivElement>(null);
  const key = colors.join(",");
  const wakeRef = useRef<(() => void) | null>(null);
  const target = useRef<{ key: string; tone: Tone }>({ key, tone });
  useEffect(() => {
    target.current = { key, tone };
    wakeRef.current?.();
  }, [key, tone]);
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
    wakeRef.current?.();
  }, [paused]);
  const failRef = useRef(onFail);
  useEffect(() => {
    failRef.current = onFail;
  }, [onFail]);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    // Холст — свой на каждый запуск: после очистки его контекст отключён, и тот же холст
    // вернул бы мёртвый контекст (в режиме разработки React монтирует эффекты дважды).
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "width:100%;height:100%;display:block";
    host.appendChild(canvas);
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) {
      canvas.remove();
      failRef.current();
      return;
    }
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      // контекст потерян прямо сейчас — это сбой, а не «WebGL нет»: пусть попробует ещё раз
      const lost = gl.isContextLost();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
      failRef.current(lost);
      return;
    }
    gl.useProgram(prog);

    // Индексы треугольников сетки — один раз.
    const V = (G + 1) * (G + 1);
    const idx = new Uint16Array(G * G * 6);
    let o = 0;
    for (let j = 0; j < G; j++)
      for (let i = 0; i < G; i++) {
        const a = j * (G + 1) + i;
        idx.set([a, a + 1, a + G + 1, a + G + 1, a + 1, a + G + 2], o);
        o += 6;
      }
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    const data = new Float32Array(V * 5);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    const aP = gl.getAttribLocation(prog, "p");
    const aL = gl.getAttribLocation(prog, "lab");
    gl.enableVertexAttribArray(aP);
    gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(aL);
    gl.vertexAttribPointer(aL, 3, gl.FLOAT, false, 20, 8);
    const uGrain = gl.getUniformLocation(prog, "grain");

    // Сетка раскладывается по осям отдельно: для каждой колонки/строки — свой участок и веса.
    type Axis = { base: number; wp: number[]; wc: number[] };
    const axis: Axis[] = [];
    for (let i = 0; i <= G; i++) {
      const s = (i / G) * 3;
      const base = Math.min(Math.floor(s), 2);
      const t = s - base;
      const wp = wcr(t);
      const wb = wbs(t);
      axis.push({ base, wp, wc: wp.map((w, n) => w + (wb[n] - w) * 0.5) });
    }

    // Новый размер холста применяем в начале кадра, прямо перед отрисовкой: смена размера стирает
    // холст, и если сделать её после кадра (ResizeObserver срабатывает уже после него), браузер
    // покажет пустой холст — меш мигает, пока, например, сворачивается боковая панель.
    let sizeDirty = true;
    const applySize = () => {
      sizeDirty = false;
      const r = canvas.getBoundingClientRect();
      // фон гладкий — хватает половины разрешения экрана
      const scale = Math.min(1, window.devicePixelRatio || 1) * 0.5;
      const w = Math.max(64, Math.min(1280, Math.round(r.width * scale)));
      const h = Math.max(64, Math.min(1280, Math.round(r.height * scale)));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    const ro = new ResizeObserver(() => {
      sizeDirty = true;
      wake();
    });
    ro.observe(canvas);
    applySize();

    // «Меньше движения» в системе: фон стоит, цвета меняются сразу
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onCalm = () => wake();
    calm.addEventListener("change", onCalm);
    let visible = true;
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) wake();
    });
    io.observe(host);
    let cur = { key: target.current.key, tone: target.current.tone };
    let to = buildMesh(cur.key.split(","), cur.tone);
    let from = to;
    let mixStart = -1e9;
    const MORPH = 1800;
    let drift = 0;
    /** отдельные «часы» цвета: цвета перетекают в своём темпе */
    let cdrift = 0;
    let last = performance.now();
    let level = 0;
    let bass = 0;
    const px = new Float32Array(16);
    const py = new Float32Array(16);
    const cl = new Float32Array(48);
    // Орбита узла: два наложенных колебания, путь не повторяется по кругу.
    const nodeAt = (n: MeshNode, d: number, amp: number) => [
      n.ox + (Math.sin(d * n.f + n.ph1) * 0.7 + Math.sin(d * n.f * 2.31 + n.ph2) * 0.3) * amp,
      n.oy + (Math.cos(d * n.f * 0.87 + n.ph2) * 0.7 + Math.cos(d * n.f * 1.93 + n.ph1) * 0.3) * amp,
    ];
    const lerp3 = (a: Lab, b: Lab, t: number): Lab => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    /** Текущий цвет узла: плавно ходит между двумя цветами. */
    const colorAt = (n: MeshNode, d: number) => lerp3(n.col, n.col2, 0.5 - 0.5 * Math.cos(d * n.fc + n.ph3));
    const ease = (x: number) => {
      const c = Math.min(1, Math.max(0, x));
      return c * c * c * (c * (c * 6 - 15) + 10);
    };

    let raf = 0;
    let lost = false;
    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      cancelAnimationFrame(raf);
      failRef.current(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);

    let drawn = false;
    const wake = () => {
      if (!raf && !lost) raf = requestAnimationFrame(frame);
    };
    const frame = (now: number) => {
      raf = 0;
      if (lost) return;
      const reduce = calm.matches;
      const dt = Math.min(100, now - last);
      last = now;
      // на паузе (фон закрыт другим экраном) не считаем: на холсте остаётся последний кадр
      const tid = tapRef.current;
      // размер поменялся — перерисовать кадр нужно и на паузе (иначе останется пустой холст)
      if (sizeDirty) {
        applySize();
        drawn = false;
      }
      const want = target.current;
      const recolor = want.key !== cur.key || want.tone !== cur.tone;
      // Закрыт, за краем экрана или просят «меньше движения» — цикл засыпает, разбудит wake().
      const still = pausedRef.current || !visible || reduce;
      const asked = !!tid && wantFrame.has(tid);
      if (drawn && still && !asked && !(recolor && reduce && visible && !pausedRef.current)) return;
      drawn = true;
      // новые цвета — сетка перетекает из текущего вида в новый
      if (recolor) {
        const m0 = ease((now - mixStart) / MORPH);
        from = to.map((n, k) => ({ ...n, ox: from[k].ox + (n.ox - from[k].ox) * m0, oy: from[k].oy + (n.oy - from[k].oy) * m0, col: lerp3(from[k].col, n.col, m0), col2: lerp3(from[k].col2, n.col2, m0) }));
        to = buildMesh(want.key.split(","), want.tone);
        cur = { ...want };
        mixStart = reduce ? -1e9 : now;
      }
      const playing = !engine.paused;
      const e = playing ? engine.energy(30, 4000) : 0;
      const b = playing ? engine.energy(30, 160) : 0;
      // Громкость сглажена на секунды, а не кадры: фон не дёргается в бит,
      // а лишь чуть живее течёт в громких местах и спокойнее — в тихих.
      const k = 1 - Math.exp(-dt / 2500);
      level += (e - level) * k;
      bass += (b - bass) * k;
      if (!reduce) {
        drift += (dt / 1000) * (0.45 + level * 0.6 * intensity);
        cdrift += (dt / 1000) * (0.3 + level * 0.3 * intensity);
      }
      const amp = reduce ? 0.05 : Math.min(0.13, 0.1 + bass * 0.03 * intensity);
      const m = ease((now - mixStart) / MORPH);
      // середина медленно закручивается туда-обратно, при смене трека — сильнее
      const ang = Math.sin(m * Math.PI) * 0.35 + (reduce ? 0 : Math.sin(drift * 0.11) * 0.22);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++) {
          const k = j * 4 + i;
          const [ax, ay] = nodeAt(from[k], drift, amp);
          const [bx, by] = nodeAt(to[k], drift, amp);
          const ex = i === 0 || i === 3;
          const ey = j === 0 || j === 3;
          // края остаются на своей стороне, но скользят вдоль неё (углы стоят)
          let x = i / 3 + (ex ? 0 : (ax + (bx - ax) * m) * (ey ? 0.7 : 1));
          let y = j / 3 + (ey ? 0 : (ay + (by - ay) * m) * (ex ? 0.7 : 1));
          if (!ex && !ey) {
            // середина медленно поворачивается
            const rx = x - 0.5;
            const ry = y - 0.5;
            x = 0.5 + rx * ca - ry * sa;
            y = 0.5 + rx * sa + ry * ca;
          }
          px[k] = -0.01 + x * 1.02;
          py[k] = -0.01 + y * 1.02;
          const fc = colorAt(from[k], cdrift);
          const tc = colorAt(to[k], cdrift);
          for (let c = 0; c < 3; c++) cl[k * 3 + c] = fc[c] + (tc[c] - fc[c]) * m;
        }
      let w = 0;
      for (let j = 0; j <= G; j++) {
        const av = axis[j];
        for (let i = 0; i <= G; i++) {
          const au = axis[i];
          let x = 0;
          let y = 0;
          let L = 0;
          let A = 0;
          let B = 0;
          for (let bb = 0; bb < 4; bb++) {
            const rj = Math.min(3, Math.max(0, av.base - 1 + bb));
            for (let aa = 0; aa < 4; aa++) {
              const k = rj * 4 + Math.min(3, Math.max(0, au.base - 1 + aa));
              const wp = au.wp[aa] * av.wp[bb];
              const wc = au.wc[aa] * av.wc[bb];
              x += px[k] * wp;
              y += py[k] * wp;
              L += cl[k * 3] * wc;
              A += cl[k * 3 + 1] * wc;
              B += cl[k * 3 + 2] * wc;
            }
          }
          data[w++] = x;
          data[w++] = y;
          data[w++] = L;
          data[w++] = A;
          data[w++] = B;
        }
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      gl.uniform1f(uGrain, 0.007);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      if (tid) {
        wantFrame.delete(tid);
        taps.get(tid)?.forEach((f) => f(canvas));
      }
      if (!still) wake();
    };
    wakeRef.current = wake;
    const wakerId = tapRef.current;
    if (wakerId) wakers.set(wakerId, wake);
    wake();
    return () => {
      cancelAnimationFrame(raf);
      lost = true; // поздний wake() больше ничего не запустит
      if (wakeRef.current === wake) wakeRef.current = null;
      if (wakerId && wakers.get(wakerId) === wake) wakers.delete(wakerId);
      ro.disconnect();
      io.disconnect();
      calm.removeEventListener("change", onCalm);
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    };
  }, [intensity]);

  return <div ref={ref} style={{ width: "100%", height: "100%" }} aria-hidden />;
}

/**
 * Запасной вариант без WebGL: несколько мягких пятен, которые дышат от громкости.
 * Рисуем в маленький canvas и растягиваем с CSS-размытием — так дёшево по ресурсам.
 */
function BlobCanvas({ colors, intensity, paused }: { colors: string[]; intensity: number; paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = colors.join(",");
  const colorsRef = useRef(colors);
  useEffect(() => {
    colorsRef.current = key.split(",");
  }, [key]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const W = (c.width = 160);
    const H = (c.height = 100);
    let raf = 0;
    let first = true;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let t0 = performance.now();
    let level = 0;
    let bass = 0;
    const blobs = Array.from({ length: 5 }, (_, i) => ({
      phase: i * 1.7,
      speed: 0.00012 + i * 0.00004,
      // повтор цвета чуть сдвигаем по оттенку и светлоте, чтобы пятна не сливались
      hueShift: [0, 0, 0, 12, -12][i],
      lightShift: [0, 0, 0, 0.06, -0.05][i],
      r: [0.42, 0.36, 0.3, 0.26, 0.22][i],
      rgb: null as [number, number, number] | null,
    }));

    const draw = (now: number) => {
      const dt = Math.min(100, now - t0);
      t0 = now;
      const playing = !engine.paused;
      const e = playing ? engine.energy(30, 4000) : 0;
      const b = playing ? engine.energy(30, 160) : 0;
      level += (e - level) * 0.12;
      bass += (b - bass) * 0.25;
      const cols = colorsRef.current;
      const k = Math.min(1, dt / 450); // перетекание к новым цветам ~1.2 с
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";
      blobs.forEach((bl, i) => {
        const target = hexToRgb(cols[i % cols.length]);
        if (!bl.rgb) bl.rgb = [...target];
        else for (let c = 0; c < 3; c++) bl.rgb[c] += (target[c] - bl.rgb[c]) * k;
        const [h, s, l] = rgbToHsl(...bl.rgb);
        bl.phase += dt * bl.speed * (1 + level * 4);
        const x = W * (0.5 + Math.cos(bl.phase * (1 + i * 0.13)) * 0.22);
        const y = H * (0.5 + Math.sin(bl.phase * (1.3 - i * 0.07)) * 0.22);
        const rad = Math.min(W, H) * bl.r * (1 + level * 0.9 * intensity + (i === 0 ? bass * 0.6 * intensity : 0));
        const hue = (h + bl.hueShift + 360) % 360;
        // серый цвет обложки остаётся серым (ч/б обложка — ч/б фон), цветной — чуть насыщеннее
        const sat = s < 0.12 ? s * 100 : Math.max(28, Math.min(90, s * 100 + 10));
        const lig = Math.max(28, Math.min(62, l * 100 + bl.lightShift * 100));
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, `hsla(${hue}, ${sat}%, ${lig}%, 0.85)`);
        g.addColorStop(1, `hsla(${hue}, ${sat}%, ${lig}%, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalCompositeOperation = "source-over";
      first = false;
      raf = calm ? 0 : requestAnimationFrame(draw);
    };
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (first || (e.isIntersecting && !paused)) raf = requestAnimationFrame(draw);
    });
    io.observe(c);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
    // calm: цикла нет — новый цвет перерисовываем заново
  }, [intensity, paused, key]);

  return (
    <canvas
      ref={ref}
      style={{ width: "100%", height: "100%", filter: "blur(40px) saturate(1.2)", transform: "scale(1.15)", opacity: 0.5, mixBlendMode: "screen" }}
      aria-hidden
    />
  );
}

/**
 * Живой фон из цветов обложки — меш-градиент. При смене трека сетка плавно перетекает в новую.
 * tone: "dark" — под текстом (тёмные узлы, белые строки читаются), "bright" — светлее, под матовым стеклом,
 * "own" — ровно свой цвет (первый в colors) и его оттенки.
 * Нет WebGL — старые мягкие пятна.
 */
export function Visualizer({
  colors,
  intensity = 1,
  tone = "dark",
  paused = false,
  className,
  style,
  id,
}: {
  colors: string[];
  intensity?: number;
  tone?: Tone;
  /** Фон закрыт (например, полноэкранным плеером) — замереть, не тратить видеокарту */
  paused?: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** Имя для стекла поверх: onMeshFrame(id) получает каждый кадр */
  id?: string;
}) {
  const [mode, setMode] = useState<"mesh" | "wait" | "blobs">("mesh");
  // Потерю контекста (сброс видеодрайвера, сон, много вкладок с WebGL) переживаем:
  // через секунду пересоздаём холст. Пятна — только если WebGL нет совсем или он теряется раз за разом.
  const [gen, setGen] = useState(0);
  const losses = useRef<number[]>([]);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (retry.current) clearTimeout(retry.current);
  }, []);
  const onFail = (lost?: boolean) => {
    const now = Date.now();
    losses.current = losses.current.filter((t) => now - t < 60_000);
    if (!lost || losses.current.length >= 3) return setMode("blobs");
    losses.current.push(now);
    // пока ждём — пустой фон под ним, без вспышки пятен
    setMode("wait");
    if (retry.current) clearTimeout(retry.current);
    retry.current = setTimeout(() => {
      setGen((g) => g + 1);
      setMode("mesh");
    }, 1000);
  };
  return (
    <div className={className} style={{ width: "100%", height: "100%", ...style }} aria-hidden>
      {mode === "mesh" ? (
        <MeshCanvas key={gen} colors={colors} intensity={intensity} tone={tone} paused={paused} onFail={onFail} tapId={id} />
      ) : mode === "blobs" ? (
        <BlobCanvas colors={colors} intensity={intensity} paused={paused} />
      ) : null}
    </div>
  );
}
