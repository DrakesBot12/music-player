"use client";
import { Visualizer } from "../../visualizer/Visualizer";
import { useThemeMesh } from "../../theme";
import s from "./shell.module.css";

/** Меш в цвете темы (фирменный или свой) на весь экран — под экраном первого запуска. */
export function BrandBackdrop({ paused = false }: { paused?: boolean }) {
  const mesh = useThemeMesh();
  return (
    <div className={s.brandBackdrop} aria-hidden>
      <Visualizer colors={mesh} intensity={1} tone="dark" paused={paused} />
      <div className={s.brandGrain} />
    </div>
  );
}
