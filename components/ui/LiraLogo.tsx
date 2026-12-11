import { useId } from "react";

/** Знак «Лиры» — геометрическая «Л»: длинный косой штрих и короткая ножка со срезом. Координаты в плитке 100×100. */
export const LIRA_MARK = "M67.8 22.8H75.6V31.1L35 77.8H20.8Z M75.6 43.3V77.8H65V56.7Z";

/**
 * Логотип: тёмная плитка с «горизонтом» снизу и белым знаком. Цвета горизонта — из темы (--logo-1…7):
 * фирменный розовый, свой цвет или цвет обложки.
 * flat — без свечения (для мелких размеров и одноцветных мест).
 */
export function LiraLogo({ size = 30, flat = false, className }: { size?: number; flat?: boolean; className?: string }) {
  const id = useId().replace(/:/g, "");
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
        <radialGradient id={`${id}h`} cx="50" cy="108" r="64" gradientUnits="userSpaceOnUse" gradientTransform="translate(50 108) scale(1.7 1) translate(-50 -108)">
          <stop offset="0" style={{ stopColor: "var(--logo-1)" }} />
          <stop offset=".3" style={{ stopColor: "var(--logo-2)" }} />
          <stop offset=".5" style={{ stopColor: "var(--logo-3)" }} />
          <stop offset=".62" style={{ stopColor: "var(--logo-4)" }} />
          <stop offset=".76" style={{ stopColor: "var(--logo-5)" }} />
          <stop offset=".9" style={{ stopColor: "var(--logo-6)" }} />
          <stop offset="1" style={{ stopColor: "var(--logo-7)" }} />
        </radialGradient>
        <linearGradient id={`${id}e`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".5" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".08" />
          <stop offset="1" stopColor="#fff" stopOpacity=".35" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" rx="22" style={{ fill: "var(--logo-7)" }} />
      <rect width="100" height="100" rx="22" fill={`url(#${id}h)`} />
      <rect x=".4" y=".4" width="99.2" height="99.2" rx="21.6" fill="none" stroke={`url(#${id}e)`} strokeWidth=".8" />
      <path fill="#fff" d={LIRA_MARK} />
    </svg>
  );
}
