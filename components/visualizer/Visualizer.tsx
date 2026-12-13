"use client";
import { useEffect, useRef, useState } from "react";
import { type Tone } from "./mesh";
import { MeshCanvas } from "./MeshCanvas";
import { BlobCanvas } from "./BlobCanvas";

/**
 * Живой фон из цветов обложки — меш-градиент. При смене трека сетка плавно перетекает в новую.
 * tone: "dark" — под текстом (тёмные узлы, белые строки читаются), "bright" — светлее, под матовым стеклом,
 * "own" — ровно свой цвет (первый в colors) и его оттенки.
 * Нет WebGL — старые мягкие пятна.
 */
export function Visualizer({
  colors,
  intensity = 1,
  tone = "dark",
  paused = false,
  className,
  style,
  id,
}: {
  colors: string[];
  intensity?: number;
  tone?: Tone;
  /** Фон закрыт (например, полноэкранным плеером) — замереть, не тратить видеокарту */
  paused?: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** Имя для стекла поверх: onMeshFrame(id) получает каждый кадр */
  id?: string;
}) {
  const [mode, setMode] = useState<"mesh" | "wait" | "blobs">("mesh");
  // Потерю контекста (сброс видеодрайвера, сон, много вкладок с WebGL) переживаем:
  // через секунду пересоздаём холст. Пятна — только если WebGL нет совсем или он теряется раз за разом.
  const [gen, setGen] = useState(0);
  const losses = useRef<number[]>([]);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (retry.current) clearTimeout(retry.current);
  }, []);
  const onFail = (lost?: boolean) => {
    const now = Date.now();
    losses.current = losses.current.filter((t) => now - t < 60_000);
    if (!lost || losses.current.length >= 3) return setMode("blobs");
    losses.current.push(now);
    // пока ждём — пустой фон под ним, без вспышки пятен
    setMode("wait");
    if (retry.current) clearTimeout(retry.current);
    retry.current = setTimeout(() => {
      setGen((g) => g + 1);
      setMode("mesh");
    }, 1000);
  };
  return (
    <div className={className} style={{ width: "100%", height: "100%", ...style }} aria-hidden>
      {mode === "mesh" ? (
        <MeshCanvas key={gen} colors={colors} intensity={intensity} tone={tone} paused={paused} onFail={onFail} tapId={id} />
      ) : mode === "blobs" ? (
        <BlobCanvas colors={colors} intensity={intensity} paused={paused} />
      ) : null}
    </div>
  );
}
