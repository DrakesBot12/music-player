"use client";
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readableOn } from "@/lib/theme/color";
import { stickerZoom, type Shape, type Sticker, type Stroke } from "@/lib/stickers";
import { blotPath, dotPath } from "./blot";
import { seeded } from "../deck/paint";

const STAR = Array.from({ length: 10 }, (_, i) => {
  const a = (i / 10) * 2 * Math.PI - Math.PI / 2;
  const r = i % 2 ? 20 : 42;
  return `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r + 3).toFixed(1)}`;
}).join("L");

/** Контуры наклеек, от −55 до 55 */
const OUTLINE: Partial<Record<Shape, string>> = {
  star: `M${STAR}Z`,
  heart: "M0 38C-14 26-42 8-42-14C-42-30-30-38-20-38C-10-38-3-32 0-24C3-32 10-38 20-38C30-38 42-30 42-14C42 8 14 26 0 38Z",
  bolt: "M12-44L-28 6H-5L-13 44L29-10H6L18-44Z",
  fire: "M2-46C8-28 34-16 34 12C34 32 19 44 0 44C-19 44-34 32-34 12C-34-4-24-12-19-24C-14-18-12-14-11-8C-4-18 2-30 2-46Z",
  smile: "M-42 0a42 42 0 1 0 84 0a42 42 0 1 0-84 0Z",
  flower: Array.from({ length: 6 }, (_, i) => dotPath(Math.cos((i * Math.PI) / 3) * 25, Math.sin((i * Math.PI) / 3) * 25, 17)).join(""),
};
export const SHAPE_COLOR: Record<Shape, string> = {
  blot: "#ff3b30",
  star: "#ffc93c",
  heart: "#ff4d6d",
  bolt: "#ffd60a",
  smile: "#ffd93d",
  fire: "#ff6b2c",
  flower: "#ff8fc7",
  tape: "#f2dfa0",
};
const LETTER_FONTS = ["var(--font-ui)", "Georgia, serif", "'Courier New', monospace", "'Arial Black', Arial, sans-serif"];
const INK = "#1b1b22";

const ShapeArt = memo(function ShapeArt({ shape, color, seed, long = 1 }: { shape: Shape; color: string; seed: number; long?: number }) {
  const blot = useMemo(() => (shape === "blot" ? blotPath(seeded(String(seed)), 0, 0, 31, 20, 0.2) : ""), [shape, seed]);
  if (shape === "blot") return <path d={blot} fill={color} />;
  if (shape === "tape") {
    const rnd = seeded(String(seed));
    // край отрезан зубчиками
    const end = Math.max(8, 92 * long);
    const edge = (x: number, dir: number) => Array.from({ length: 7 }, (_, i) => `${x + (i % 2 ? dir * (3 + rnd() * 3) : 0)} ${-20 + (i * 40) / 6}`);
    const d = `M${[...edge(-end, 1), ...edge(end, -1).reverse()].join("L")}Z`;
    return (
      <>
        <path d={d} fill={color} opacity="0.78" />
        <path d={`M${8 - end}-14H${end - 8}M${8 - end} 13H${end - 8}`} stroke="#fff" strokeWidth="1.5" opacity="0.28" />
      </>
    );
  }
  const d = OUTLINE[shape]!;
  return (
    <>
      <path d={d} transform="translate(0 3)" fill="#000" stroke="#000" strokeWidth="14" strokeLinejoin="round" opacity="0.2" />
      <path d={d} fill="#fff" stroke="#fff" strokeWidth="13" strokeLinejoin="round" />
      <path d={d} fill={color} stroke={color} strokeWidth="4" strokeLinejoin="round" />
      {shape === "smile" && (
        <>
          <ellipse cx="-14" cy="-10" rx="5" ry="8" fill={INK} />
          <ellipse cx="14" cy="-10" rx="5" ry="8" fill={INK} />
          <path d="M-22 10C-14 27 14 27 22 10" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
        </>
      )}
      {shape === "fire" && <path d="M1-6C5 4 17 10 17 23C17 34 9 41 0 41C-9 41-17 34-17 23C-17 14-11 10-8 2C-5 5-4 7-3 11C0 6 2 0 1-6Z" fill="#ffe27a" />}
      {shape === "flower" && <circle r="14" fill={color.toLowerCase() === "#ffcc00" ? "#fff" : "#ffd84d"} />}
      {shape === "heart" && <path d="M-31-16C-31-24-26-28-20-29" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity="0.65" />}
    </>
  );
});

const LetterArt = memo(function LetterArt({ text, color, seed }: { text: string; color: string; seed: number }) {
  // вырезана из журнала: края неровные, шрифт у каждой свой
  const rnd = seeded(String(seed));
  const j = () => (rnd() - 0.5) * 9;
  const d = `M${[[-30 + j(), -36 + j()], [30 + j(), -36 + j()], [30 + j(), 36 + j()], [-30 + j(), 36 + j()]].map((p) => p.map((v) => v.toFixed(1)).join(" ")).join("L")}Z`;
  return (
    <>
      <path d={d} transform="translate(0 2.5)" opacity="0.25" />
      <path d={d} fill={color} />
      <text textAnchor="middle" y="20" fontSize="56" fontWeight="800" fill={readableOn(color)} style={{ fontFamily: LETTER_FONTS[Math.floor(rnd() * LETTER_FONTS.length)] }}>
        {text}
      </text>
    </>
  );
});

/** Плавная линия через середины отрезков */
function line(p: number[]) {
  if (p.length < 4) return `M${p[0]} ${p[1]}h.01`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i]} ${p[i + 1]} ${((p[i] + p[i + 2]) / 2).toFixed(1)} ${((p[i + 1] + p[i + 3]) / 2).toFixed(1)}`;
  return d + `L${p[p.length - 2]} ${p[p.length - 1]}`;
}
/** Баллончик: у каждой точки своё облачко капель — стёрли точку, пропало и облачко */
function spray({ points, width }: Stroke) {
  let d = "";
  for (let i = 0; i < points.length; i += 2) {
    const rnd = seeded(`${points[i]}:${points[i + 1]}`);
    for (let k = 0; k < 20; k++) {
      const a = rnd() * 2 * Math.PI;
      const r = (rnd() ** 0.8 * width) / 2;
      d += dotPath(points[i] + Math.cos(a) * r, points[i + 1] + Math.sin(a) * r, 0.8 + rnd() ** 2 * width * 0.025);
    }
  }
  return d;
}

export const StrokeArt = memo(function StrokeArt({ stroke, touch }: { stroke: Stroke; touch?: boolean }) {
  const d = useMemo(() => (stroke.tool === "spray" ? spray(stroke) : line(stroke.points)), [stroke]);
  const path = { d, fill: "none", strokeLinejoin: "round", strokeLinecap: stroke.tool === "marker" ? "square" : "round" } as const;
  return (
    <>
      {stroke.tool === "spray" ? <path d={d} fill={stroke.color} opacity="0.9" /> : <path {...path} stroke={stroke.color} strokeWidth={stroke.width} opacity={stroke.tool === "marker" ? 0.55 : 1} />}
      {/* тонкую линию пальцем не поймать — ловим шире */}
      {touch && <path {...path} d={line(stroke.points)} stroke="transparent" strokeWidth={stroke.width + 26} pointerEvents="stroke" />}
    </>
  );
});

export const StickerArt = memo(function StickerArt({ item, touch }: { item: Sticker; touch?: boolean }) {
  if (item.kind === "shape") return <ShapeArt shape={item.shape} color={item.color} seed={item.seed} long={item.wide} />;
  if (item.kind === "letter") return <LetterArt text={item.text} color={item.color} seed={item.seed} />;
  if (item.kind === "emoji")
    return (
      <text textAnchor="middle" y="33" fontSize="92" fill="#000" style={{ fontFamily: "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" }}>
        {item.text}
      </text>
    );
  if (item.kind === "image") return <image href={item.src} x={-item.w / 2} y={-item.h / 2} width={item.w} height={item.h} />;
  if (item.kind === "text")
    return (
      <text textAnchor="middle" y="26" fontSize="90" fontWeight="700" fill={item.color} style={{ fontFamily: "'Caveat', var(--cjk), cursive" }}>
        {item.text}
      </text>
    );
  return item.strokes.map((x, i) => <StrokeArt key={i} stroke={x} touch={touch} />);
});

/** Наклейка на своём месте; w × h — корпус в пикселях */
export function Placed({ item, w, h, children, ...rest }: { item: Sticker; w: number; h: number } & React.SVGProps<SVGGElement>) {
  const z = stickerZoom(item, w, h);
  // скотч отматывают, а не растягивают: зубчики по краям остаются прежними
  const wide = item.kind === "shape" && item.shape === "tape" ? 1 : item.wide;
  return (
    <g transform={`translate(${(item.x * w).toFixed(2)} ${(item.y * h).toFixed(2)}) rotate(${item.turn.toFixed(2)}) scale(${(z * wide).toFixed(4)} ${(z * item.tall).toFixed(4)})`} {...rest}>
      {children}
    </g>
  );
}

/** Размер элемента в пикселях, живой */
export function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox((b) => (b?.w === el.offsetWidth && b.h === el.offsetHeight ? b : { w: el.offsetWidth, h: el.offsetHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, box };
}

/** Наклейки на кассете или пластинке. Слой ровно по их размеру */
export function StickerLayer({ items, className }: { items?: Sticker[]; className: string }) {
  const { ref, box } = useBox<HTMLDivElement>();
  return (
    <div ref={ref} className={className} data-flip="" aria-hidden>
      {!!items?.length && box && (
        <svg width={box.w} height={box.h} style={{ display: "block" }}>
          {items.map((x) => (
            <Placed key={x.id} item={x} w={box.w} h={box.h}>
              <StickerArt item={x} />
            </Placed>
          ))}
        </svg>
      )}
    </div>
  );
}
