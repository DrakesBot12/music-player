"use client";
import type { CSSProperties } from "react";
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
}: {
  track: Track | null | undefined;
  size?: number | string;
  full?: boolean;
  radius?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const thumb = useThumb(full ? null : track);
  const big = useCover(full ? track : null);
  const url = full ? big : thumb;
  const h = hue(track?.title ?? "");
  return (
    <div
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
        <img src={url} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : (
        <Icon name="music" size={typeof size === "number" ? Math.max(14, size * 0.32) : 32} />
      )}
    </div>
  );
}
