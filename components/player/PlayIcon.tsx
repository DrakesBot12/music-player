"use client";
import { usePlayer } from "@/store/player";
import { Icon } from "../ui/Icon";

/**
 * Значок кнопки «играть / пауза» — по состоянию самого <audio>.
 * Пока трек грузится или буферизуется, вместо значка крутится индикатор.
 */
export function PlayIcon({ size = 22 }: { size?: number }) {
  const playing = usePlayer((p) => p.playing);
  const buffering = usePlayer((p) => p.buffering);
  if (buffering)
    return <span className="spinner" style={{ width: size * 0.82, height: size * 0.82 }} role="status" aria-label="Трек загружается" />;
  return <Icon name={playing ? "pause" : "play"} size={size} />;
}

/** Подпись для кнопки: что сейчас произойдёт по нажатию. */
export function usePlayLabel() {
  const playing = usePlayer((p) => p.playing);
  const buffering = usePlayer((p) => p.buffering);
  return buffering ? "Загружается — нажмите, чтобы остановить" : playing ? "Пауза (пробел)" : "Играть (пробел)";
}
