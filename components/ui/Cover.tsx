"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Track } from "@/lib/types";
import { useCover, useThumb } from "../hooks";
import { Icon } from "./Icon";

function hue(str: string) {
  let h = 0;
  for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function Cover({
  track,
  size,
  full = false,
  radius = 8,
  className,
  style,
  lazy = false,
}: {
  track: Track | null | undefined;
  size?: number | string;
  full?: boolean;
  radius?: number;
  className?: string;
  style?: CSSProperties;
  /** Грузить миниатюру, только когда обложка рядом с экраном (длинные списки, аудит D-01). */
  lazy?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(!lazy);
  useEffect(() => {
    const el = box.current;
    if (near || !el) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  const thumb = useThumb(full || !near ? null : track);
  const big = useCover(full ? track : null);
  const url = full ? big : thumb;
  const h = hue(track?.title ?? "");
  return (
    <div
      ref={box}
      className={className}
      style={{
        width: size,
        height: size,
        aspectRatio: "1",
        borderRadius: radius,
        overflow: "hidden",
        flex: "none",
        background: url ? "#1a1a1e" : `linear-gradient(135deg, hsl(${h} 45% 32%), hsl(${(h + 60) % 360} 50% 18%))`,
        display: "grid",
        placeItems: "center",
        color: "rgba(255,255,255,.55)",
        ...style,
      }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" draggable={false} decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        <Icon name="music" size={typeof size === "number" ? Math.max(14, size * 0.32) : 32} />
      )}
    </div>
  );
}
