"use client";
import Link from "next/link";
import { artistHref, splitArtists } from "@/lib/artists";
import { useUI } from "@/store/ui";
import s from "./track.module.css";

/**
 * Имена исполнителей — ссылки на их страницы. Клик не запускает трек под ним
 * и закрывает полноэкранный плеер, если ссылка была в нём.
 */
export function ArtistLinks({ artist, className }: { artist: string; className?: string }) {
  const names = splitArtists(artist);
  if (!names.length) return <span className={`${s.artistLinks} ${className ?? ""}`}>{artist}</span>;
  return (
    <span className={`${s.artistLinks} ${className ?? ""}`}>
      {names.map((n, i) => (
        <span key={n}>
          {i > 0 && ", "}
          <Link
            href={artistHref(n)}
            className={s.artistLink}
            onClick={(e) => {
              e.stopPropagation();
              const ui = useUI.getState();
              if (ui.fullscreen) ui.setFullscreen(false);
              if (ui.queueOpen) ui.setQueueOpen(false);
            }}
          >
            {n}
          </Link>
        </span>
      ))}
    </span>
  );
}
