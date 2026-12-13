"use client";
import { usePlayer } from "@/store/player";
import { Icon } from "../ui/Icon";
import s from "./player.module.css";

/** Кнопка «Без звука» — общая для плеера внизу и кнопок на обложке */
export function MuteButton({ className }: { className: string }) {
  const v = usePlayer((p) => (p.muted ? 0 : p.volume));
  const muted = usePlayer((p) => p.muted);
  return (
    <button className={className} onClick={usePlayer.getState().toggleMute} title="Без звука (M)" aria-label="Без звука" aria-pressed={muted}>
      <Icon name={v === 0 ? "mute" : v < 0.5 ? "volume-low" : "volume"} />
    </button>
  );
}

/** Ползунок громкости */
export function VolumeRange({ className = "" }: { className?: string }) {
  const v = usePlayer((p) => (p.muted ? 0 : p.volume));
  return (
    <input
      type="range"
      className={`range ${className}`}
      min={0}
      max={1}
      step={0.01}
      value={v}
      style={{ "--p": `${v * 100}%` } as React.CSSProperties}
      onChange={(e) => usePlayer.getState().setVolume(Number(e.target.value))}
      aria-label="Громкость"
    />
  );
}

export function Volume() {
  return (
    <div className={s.volume}>
      <MuteButton className="icon-btn" />
      <VolumeRange className={s.volumeRange} />
    </div>
  );
}
