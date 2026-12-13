"use client";
import { useEffect, useRef } from "react";
import { engine } from "@/lib/audio/engine";
import { type Lab, type MeshNode, type Tone, buildMesh } from "./mesh";
import { taps, wakers, wantFrame } from "./frames";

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
export function MeshCanvas({ colors, intensity, tone, paused, onFail, tapId }: { colors: string[]; intensity: number; tone: Tone; paused: boolean; onFail: (lost?: boolean) => void; tapId?: string }) {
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
