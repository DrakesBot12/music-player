"use client";
import { useEffect, useRef } from "react";
import { engine } from "@/lib/audio/engine";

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

/**
 * Живая «клякса» из нескольких мягких пятен, которые дышат от громкости.
 * Цвета пятен — из обложки (2–3 цвета по кругу); при смене трека они плавно перетекают.
 * Рисуем в маленький canvas и растягиваем с CSS-размытием — так дёшево по ресурсам.
 */
export function Visualizer({
  colors,
  intensity = 1,
  className,
  style,
}: {
  colors: string[];
  intensity?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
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
      const dt = now - t0;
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
        const sat = Math.max(28, Math.min(90, s * 100 + 10));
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
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [intensity]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: "100%", height: "100%", filter: "blur(40px) saturate(1.2)", transform: "scale(1.15)", ...style }}
      aria-hidden
    />
  );
}
