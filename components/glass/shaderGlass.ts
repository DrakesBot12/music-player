"use client";
import { useEffect, useRef, useState } from "react";
import { BLUR_ITERATIONS, FS_GLASS, GLASS_DEFAULTS, SHADOW_PAD, VS_GLASS } from "@/lib/glass/shader";
import type { LiquidKind } from "@/store/prefs";
import { onMeshFrame, requestMeshFrame } from "../visualizer/frames";

/** Виды стекла — как на демо библиотеки: обычное, матовое, тёмное. */
const KINDS: Record<LiquidKind, { blurAmount: number; brightness: number }> = {
  clear: { blurAmount: 0, brightness: 0 },
  frosted: { blurAmount: 0.5, brightness: 0 },
  dark: { blurAmount: 0.4, brightness: -0.3 },
};
/** Над живым фоном стекло обновляется не чаще: ~30 кадров/с, при «Меньше движения» — ~10 */
const MESH_GAP = 31;
const MESH_GAP_REDUCED = 95;

/**
 * Замер: в консоли браузера
 *   __liraGlass = {frames:0, ms:0, max:0}; setTimeout(() => console.table(__liraGlass), 5000)
 * — за 5 секунд: сколько раз стекло перерисовалось и сколько мс процессора на это ушло.
 */
type GlassStats = { frames: number; ms: number; max: number };
function track(ms: number) {
  const st = (window as unknown as { __liraGlass?: GlassStats }).__liraGlass;
  if (!st) return; // замер не включён
  st.frames++;
  st.ms = Math.round((st.ms + ms) * 100) / 100;
  st.max = Math.max(st.max, Math.round(ms * 100) / 100);
}

/** Наведение — кнопка темнеет */
const HOVER_DARKEN = -0.15;
/**
 * Что под стеклом: картинка во весь root (обложка, как object-fit: cover) или живой меш-фон
 * (его кадры приходят через onMeshFrame). dim — тёмный слой, который на экране лежит поверх фона.
 */
export type GlassSource = { type: "image"; url: string | null | undefined; dim?: number } | { type: "mesh"; id: string; dim?: number };

/**
 * «Жидкое стекло» — шейдер библиотеки liquidglass, но без снимков страницы: фон берётся
 * напрямую (обложка или кадр меша). Один WebGL-холст на все плашки внутри root (data-lg-glass);
 * картинка перерисовывается, только когда что-то поменялось, меш — вместе с его кадрами.
 * Пока стекло нарисовано, у root стоит data-lg — CSS убирает у плашек свою подложку.
 */
export function useShaderGlass(root: HTMLElement | null, source: GlassSource, enabled: boolean, kind: LiquidKind) {
  const api = useRef<{ setSource(src: GlassSource): void; setKind(k: LiquidKind): void } | null>(null);
  const srcKey = source.type === "image" ? `img:${source.url ?? ""}:${source.dim ?? 0}` : `mesh:${source.id}:${source.dim ?? 0}`;
  const srcRef = useRef(source);
  const kindRef = useRef(kind);
  // WebGL сброшен и вернулся — программу и текстуры надо создать заново: перезапуск эффекта
  const [gen, setGen] = useState(0);

  useEffect(() => {
    srcRef.current = source;
    api.current?.setSource(source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey]);
  useEffect(() => {
    kindRef.current = kind;
    api.current?.setKind(kind);
  }, [kind]);

  useEffect(() => {
    if (!root || !enabled) return;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = `position:absolute;left:${-SHADOW_PAD}px;top:${-SHADOW_PAD}px;z-index:-1;pointer-events:none;`;
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: false });
    if (!gl) return;
    root.insertBefore(canvas, root.firstChild);
    // холст стоит относительно root — root должен быть позиционирован
    const staticRoot = getComputedStyle(root).position === "static";
    if (staticRoot) root.style.setProperty("position", "relative");
    // своя стопка: холст (z-index:-1) ложится под кнопки, но над фоном root
    const prevIsolation = root.style.getPropertyValue("isolation");
    root.style.setProperty("isolation", "isolate");

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS_GLASS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS_GLASS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      canvas.remove();
      return;
    }
    gl.useProgram(prog);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    const u = Object.fromEntries(
      [
        "u_bgTex", "u_blurTex", "u_center", "u_size", "u_radius", "u_res", "u_pad", "u_refract", "u_chroma", "u_edgeHL", "u_spec",
        "u_fresnel", "u_distort", "u_alpha", "u_sat", "u_tint", "u_zRadius", "u_brightness", "u_shadowAlpha", "u_shadowSpread",
        "u_shadowOffY", "u_bevelMode", "u_pass",
      ].map((n) => [n, U(n)]),
    );
    // квадрат плашки: ±0,5 от середины (шейдер сам умножает на размер с полями)
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const makeTex = () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const bgTex = makeTex();
    const blurTex = makeTex();
    const scene = document.createElement("canvas");
    const blurred = document.createElement("canvas");

    let img: HTMLImageElement | null = null;
    /** Меш: последний кадр уже в текстуре (на паузе меш не рисует — держим его) */
    let meshTex = false;
    let unsub: (() => void) | null = null;
    const dim = () => srcRef.current.dim ?? 0;
    let texKey = "";
    let hover: Element | null = null;
    let raf = 0;
    let dead = false;
    // меш: когда рисовали последний раз, где root был относительно фона, нужен ли кадр вне очереди
    let lastMesh = 0;
    let lastOff = "";
    let force = true;
    let visible = true;
    /** Скругления кнопок: меняются только вместе с размером или наведением (тогда зовётся schedule) */
    let radii = new WeakMap<HTMLElement, string>();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const dpr = () => Math.min(2, window.devicePixelRatio || 1);

    /** Обложка (как на экране: object-fit cover, притемнена) — в текстуру размером с холст. */
    const upload = (W: number, H: number, ratio: number) => {
      if (!img || !img.complete || !img.naturalWidth) return false;
      const key = `${img.src}|${W}x${H}|${kindRef.current}`;
      if (key === texKey) return true;
      const pad = SHADOW_PAD * ratio;
      const cw = W - pad * 2;
      const ch = H - pad * 2;
      const s = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
      const sw = cw / s;
      const sh = ch / s;
      const sx = (img.naturalWidth - sw) / 2;
      const sy = (img.naturalHeight - sh) / 2;
      scene.width = W;
      scene.height = H;
      const c = scene.getContext("2d")!;
      // поля под тени: обложка, растянутая на весь холст, — чтобы у края не было чёрной рамки
      c.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
      c.drawImage(img, sx, sy, sw, sh, pad, pad, cw, ch);
      if (dim() > 0) {
        c.fillStyle = `rgba(0,0,0,${dim()})`;
        c.fillRect(0, 0, W, H);
      }
      try {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.bindTexture(gl.TEXTURE_2D, bgTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene);
        // размытие как у библиотеки: шаг blurAmount·2,5 текселя, 9 отводов, BLUR_ITERATIONS проходов
        // по каждой оси — по сути гаусс с σ ≈ 1,75·шаг·√проходов
        const step = KINDS[kindRef.current].blurAmount * 2.5;
        blurred.width = W;
        blurred.height = H;
        const b = blurred.getContext("2d")!;
        b.filter = step > 0 ? `blur(${(1.75 * step * Math.sqrt(BLUR_ITERATIONS)).toFixed(2)}px)` : "none";
        b.drawImage(scene, 0, 0);
        gl.bindTexture(gl.TEXTURE_2D, blurTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, blurred);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      } catch {
        // обложка с чужого сайта без CORS — стекло не рисуем, остаётся обычное
        return false;
      }
      texKey = key;
      return true;
    };

    /** Кадр меша — в текстуру: кусок под root с полями. Меш гладкий, размывать его не нужно. */
    const uploadMesh = (mc: HTMLCanvasElement, W: number, H: number) => {
      const mr = mc.getBoundingClientRect();
      const rr = root.getBoundingClientRect();
      if (!mr.width || !mr.height) return false;
      const k = rr.width / root.offsetWidth || 1;
      const padPx = SHADOW_PAD * k;
      const fx = mc.width / mr.width;
      const fy = mc.height / mr.height;
      // смена размера заново выделяет холст — только когда он правда другой
      if (scene.width !== W || scene.height !== H) {
        scene.width = W;
        scene.height = H;
      }
      const c = scene.getContext("2d")!;
      c.clearRect(0, 0, W, H);
      c.drawImage(mc, (rr.left - padPx - mr.left) * fx, (rr.top - padPx - mr.top) * fy, (rr.width + padPx * 2) * fx, (rr.height + padPx * 2) * fy, 0, 0, W, H);
      if (dim() > 0) {
        c.fillStyle = `rgba(0,0,0,${dim()})`;
        c.fillRect(0, 0, W, H);
      }
      // меш гладкий — размытая копия не нужна: одна текстура идёт в оба слота шейдера
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.bindTexture(gl.TEXTURE_2D, bgTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      meshTex = true;
      return true;
    };

    const render = (mesh?: HTMLCanvasElement) => {
      const t0 = performance.now();
      draw(mesh);
      track(performance.now() - t0);
    };
    const draw = (mesh?: HTMLCanvasElement) => {
      raf = 0;
      if (dead) return;
      const ratio = dpr();
      const w = root.offsetWidth;
      const h = root.offsetHeight;
      if (!w || !h) return;
      const W = Math.round((w + SHADOW_PAD * 2) * ratio);
      const H = Math.round((h + SHADOW_PAD * 2) * ratio);
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
        canvas.style.width = `${w + SHADOW_PAD * 2}px`;
        canvas.style.height = `${h + SHADOW_PAD * 2}px`;
      }
      const isMesh = srcRef.current.type === "mesh";
      const ok = isMesh ? (mesh ? uploadMesh(mesh, W, H) : meshTex) : upload(W, H, ratio);
      if (!ok) {
        delete root.dataset.lg;
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }
      // плеер может быть посреди анимации (масштаб) — переводим экранные размеры обратно в свои
      const rr = root.getBoundingClientRect();
      const k = rr.width / w || 1;
      const k2 = (x: number) => (x / k) * ratio;
      const g = GLASS_DEFAULTS;
      const tune = KINDS[kindRef.current];

      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgTex);
      gl.uniform1i(u.u_bgTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, isMesh ? bgTex : blurTex);
      gl.uniform1i(u.u_blurTex, 1);
      gl.uniform2f(u.u_res, W, H);
      gl.uniform1f(u.u_pad, SHADOW_PAD * ratio);
      gl.uniform1f(u.u_refract, g.refraction);
      gl.uniform1f(u.u_chroma, g.chromAberration);
      gl.uniform1f(u.u_edgeHL, g.edgeHighlight);
      gl.uniform1f(u.u_spec, g.specular);
      gl.uniform1f(u.u_fresnel, g.fresnel);
      gl.uniform1f(u.u_distort, g.distortion);
      gl.uniform1f(u.u_alpha, g.opacity);
      gl.uniform1f(u.u_sat, g.saturation);
      gl.uniform1f(u.u_tint, g.tintStrength);
      gl.uniform1f(u.u_shadowAlpha, g.shadowOpacity);
      gl.uniform1f(u.u_shadowSpread, g.shadowSpread * ratio);
      gl.uniform1f(u.u_shadowOffY, g.shadowOffsetY * ratio);
      gl.uniform1f(u.u_bevelMode, g.bevelMode);

      // размеры и скругления читаем один раз на кадр, а не на каждый проход
      const plates = [...root.querySelectorAll<HTMLElement>("[data-lg-glass]")].map((el) => {
        let br = radii.get(el);
        if (br == null) radii.set(el, (br = getComputedStyle(el).borderTopLeftRadius));
        return { el, r: el.getBoundingClientRect(), br };
      });
      for (const pass of [0, 1]) {
        gl.uniform1f(u.u_pass, pass);
        for (const { el, r, br } of plates) {
          if (!r.width || !r.height) continue;
          const bw = r.width / k;
          const bh = r.height / k;
          const rad = br.endsWith("%") ? (Math.min(bw, bh) * parseFloat(br)) / 100 : parseFloat(br) || 0;
          gl.uniform2f(u.u_center, k2(r.left + r.width / 2 - rr.left) + SHADOW_PAD * ratio, k2(r.top + r.height / 2 - rr.top) + SHADOW_PAD * ratio);
          gl.uniform2f(u.u_size, bw * ratio, bh * ratio);
          gl.uniform1f(u.u_radius, rad * ratio);
          // фаска — не толще половины кнопки, иначе маленькая кнопка целиком «купол»
          gl.uniform1f(u.u_zRadius, Math.min(g.zRadius, Math.min(bw, bh) / 2) * ratio);
          gl.uniform1f(u.u_brightness, g.brightness + tune.brightness + (el === hover ? HOVER_DARKEN : 0));
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }
      gl.disable(gl.BLEND);
      // за меткой следит LiquidGlass — ставим один раз, а не на каждом кадре
      if (root.dataset.lg === undefined) root.dataset.lg = "";
    };
    const schedule = () => {
      if (dead) return;
      radii = new WeakMap();
      const s = srcRef.current;
      // меш: рисуем вместе с его следующим кадром (на паузе он отрисует один по просьбе)
      if (s.type === "mesh") {
        force = true;
        return requestMeshFrame(s.id);
      }
      if (!raf) raf = requestAnimationFrame(() => render());
    };

    const setSource = (source: GlassSource) => {
      texKey = "";
      meshTex = false;
      unsub?.();
      unsub = null;
      if (source.type === "mesh") {
        img = null;
        force = true;
        unsub = onMeshFrame(source.id, (mc) => {
          // кнопки за краем экрана — не рисуем вовсе
          if (!visible && !force) return;
          const now = performance.now();
          // root сдвинулся относительно фона (прокрутка, анимация) — рисуем сразу, иначе стекло отстанет
          const mr = mc.getBoundingClientRect();
          const rr = root.getBoundingClientRect();
          const off = `${Math.round(rr.left - mr.left)},${Math.round(rr.top - mr.top)},${Math.round(rr.width)}`;
          if (!force && off === lastOff && now - lastMesh < (reduce ? MESH_GAP_REDUCED : MESH_GAP)) return;
          force = false;
          lastMesh = now;
          lastOff = off;
          render(mc);
        });
        return;
      }
      const src = source.url;
      if (!src) {
        img = null;
        schedule();
        return;
      }
      const next = new Image();
      if (!/^(blob|data):/.test(src)) next.crossOrigin = "anonymous";
      next.onload = () => {
        if (dead || img !== next) return;
        schedule();
      };
      next.src = src;
      img = next;
      if (next.complete) schedule();
    };
    api.current = {
      setSource,
      setKind: () => {
        texKey = "";
        schedule();
      },
    };
    setSource(srcRef.current);

    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) schedule();
    });
    io.observe(root);
    const ro = new ResizeObserver(schedule);
    ro.observe(root);
    root.querySelectorAll("[data-lg-glass]").forEach((el) => ro.observe(el));
    const onOver = (e: PointerEvent) => {
      const g = (e.target as Element).closest?.("[data-lg-glass]") ?? null;
      if (g !== hover) {
        hover = g;
        schedule();
      }
    };
    const onLeave = () => {
      if (hover) {
        hover = null;
        schedule();
      }
    };
    // кнопки проявляются при наведении на обложку — заодно рисуем стекло свежим кадром
    const onEnter = () => schedule();
    root.addEventListener("pointerenter", onEnter);
    root.addEventListener("pointerover", onOver);
    root.addEventListener("pointerleave", onLeave);
    window.addEventListener("resize", schedule);
    const onLost = (e: Event) => {
      e.preventDefault();
      delete root.dataset.lg;
    };
    const onRestored = () => setGen((g) => g + 1);
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);

    return () => {
      dead = true;
      api.current = null;
      unsub?.();
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      root.removeEventListener("pointerenter", onEnter);
      root.removeEventListener("pointerover", onOver);
      root.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", schedule);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
      delete root.dataset.lg;
      if (staticRoot) root.style.removeProperty("position");
      if (prevIsolation) root.style.setProperty("isolation", prevIsolation);
      else root.style.removeProperty("isolation");
    };
  }, [root, enabled, gen]);
}
