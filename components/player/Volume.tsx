"use client";
import { usePlayer } from "@/store/player";
import { Icon } from "../ui/Icon";
import s from "./player.module.css";

export function Volume() {
  const volume = usePlayer((p) => p.volume);
  const muted = usePlayer((p) => p.muted);
  const { setVolume, toggleMute } = usePlayer.getState();
  const v = muted ? 0 : volume;
  return (
    <div className={s.volume}>
      <button className="icon-btn" onClick={toggleMute} title="Без звука (M)" aria-label="Без звука" aria-pressed={muted}>
        <Icon name={v === 0 ? "mute" : v < 0.5 ? "volume-low" : "volume"} />
      </button>
      <input
        type="range"
        className={`range ${s.volumeRange}`}
        min={0}
        max={1}
        step={0.01}
        value={v}
        style={{ "--p": `${v * 100}%` } as React.CSSProperties}
        onChange={(e) => setVolume(Number(e.target.value))}
        aria-label="Громкость"
      />
    </div>
  );
}
