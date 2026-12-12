"use client";
import { useRef } from "react";
import { usePlayer } from "@/store/player";
import { Icon } from "../ui/Icon";
import { useWheelVolume } from "./useWheelVolume";
import s from "./player.module.css";

/**
 * Круглая кнопка громкости: при наведении из неё выезжает вправо ползунок.
 * Клик — без звука, колёсико — тише/громче.
 */
export function VolumePop({ className, dark = false, glass = false }: { className?: string; dark?: boolean; /** стекло рисует общий холст (кнопки на обложке) */ glass?: boolean }) {
  const volume = usePlayer((p) => p.volume);
  const muted = usePlayer((p) => p.muted);
  const v = muted ? 0 : volume;
  const P = usePlayer.getState();

  const box = useRef<HTMLDivElement>(null);
  useWheelVolume(box);

  return (
    <div ref={box} className={`${s.volPop} ${dark ? s.volPopDark : ""} ${className ?? ""}`} data-lg-glass={glass ? "" : undefined}>
      <button className={s.volPopBtn} onClick={P.toggleMute} title="Без звука (M)" aria-label="Без звука" aria-pressed={muted}>
        <Icon name={v === 0 ? "mute" : v < 0.5 ? "volume-low" : "volume"} />
      </button>
      <div className={s.volPopSlide}>
        <input
          type="range"
          className="range"
          min={0}
          max={1}
          step={0.01}
          value={v}
          style={{ "--p": `${v * 100}%` } as React.CSSProperties}
          onChange={(e) => P.setVolume(Number(e.target.value))}
          aria-label="Громкость"
        />
      </div>
    </div>
  );
}
