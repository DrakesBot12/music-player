"use client";
import { useEffect, useId, useState } from "react";
import { LIRA_MARK } from "@/lib/theme/brand";
import { useTheme } from "../theme";
import s from "./ui.module.css";

const STOPS = [0, 0.3, 0.5, 0.62, 0.76, 0.9, 1];

/**
 * Логотип: тёмная плитка с «горизонтом» снизу и белым знаком. Цвета горизонта — из темы:
 * фирменный розовый, свой цвет или цвет обложки. Цвет сменился — старый горизонт уходит вниз,
 * за ним поднимается новый.
 * flat — без свечения (для мелких размеров и одноцветных мест).
 */
export function LiraLogo({ size = 30, flat = false, className }: { size?: number; flat?: boolean; className?: string }) {
  const id = useId();
  const colors = useTheme((t) => t.theme.logo);
  // последний слой — нынешний, остальные уходят вниз
  const [layers, setLayers] = useState([{ n: 0, colors }]);
  const top = layers[layers.length - 1];
  if (top.colors.join() !== colors.join()) setLayers([...layers.slice(-2), { n: top.n + 1, colors }]);
  // Ушедшие убираем по времени: если листать быстро, слой не успевает подняться и «конца анимации» у него нет.
  useEffect(() => {
    if (layers.length < 2) return;
    const t = setTimeout(() => setLayers((was) => was.slice(-1)), 600);
    return () => clearTimeout(t);
  }, [layers]);
  if (flat) {
    return (
      <svg className={className} width={size} height={size} viewBox="0 0 100 100" aria-hidden>
        <path fill="currentColor" transform="translate(50 50) scale(1.15) translate(-48.2 -50.3)" d={LIRA_MARK} />
      </svg>
    );
  }
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <defs>
        {layers.map((l) => (
          <radialGradient key={l.n} id={`${id}h${l.n}`} cx="50" cy="108" r="64" gradientUnits="userSpaceOnUse" gradientTransform="translate(50 108) scale(1.7 1) translate(-50 -108)">
            {/* край прозрачный: под ним плитка, и у движущегося слоя не видно границы */}
            {STOPS.map((o, i) => (
              <stop key={o} offset={o} stopColor={l.colors[i]} stopOpacity={o === 1 ? 0 : 1} />
            ))}
          </radialGradient>
        ))}
        <clipPath id={`${id}c`}>
          <rect width="100" height="100" rx="22" />
        </clipPath>
        <linearGradient id={`${id}e`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".5" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".08" />
          <stop offset="1" stopColor="#fff" stopOpacity=".35" />
        </linearGradient>
      </defs>
      <rect className={s.logoBase} width="100" height="100" rx="22" style={{ fill: colors[6] }} />
      <g clipPath={`url(#${id}c)`}>
        {layers.map((l) => {
          const leaving = l.n !== top.n;
          return (
            <rect
              key={l.n}
              className={`${s.horizon} ${leaving ? s.horizonOut : l.n ? s.horizonIn : ""}`}
              // выше плитки: поднимается с лёгким перелётом, и снизу не должно быть щели
              width="100"
              height="125"
              fill={`url(#${id}h${l.n})`}
            />
          );
        })}
      </g>
      <rect x=".4" y=".4" width="99.2" height="99.2" rx="21.6" fill="none" stroke={`url(#${id}e)`} strokeWidth=".8" />
      <path fill="#fff" d={LIRA_MARK} />
    </svg>
  );
}
