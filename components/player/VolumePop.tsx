"use client";
import { useRef } from "react";
import { useWheelVolume } from "./useWheelVolume";
import { MuteButton, VolumeRange } from "./Volume";
import s from "./player.module.css";

/**
 * Круглая кнопка громкости: при наведении из неё выезжает вправо ползунок.
 * Клик — без звука, колёсико — тише/громче.
 */
export function VolumePop({ className, dark = false, glass = false }: { className?: string; dark?: boolean; /** стекло рисует общий холст (кнопки на обложке) */ glass?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useWheelVolume(box);

  return (
    <div ref={box} className={`${s.volPop} ${dark ? s.volPopDark : ""} ${className ?? ""}`} data-lg-glass={glass ? "" : undefined}>
      <MuteButton className={s.volPopBtn} />
      <div className={s.volPopSlide}>
        <VolumeRange />
      </div>
    </div>
  );
}
