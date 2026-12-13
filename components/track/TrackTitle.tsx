"use client";
import { useRouter } from "next/navigation";
import type { Track } from "@/lib/types";
import { placesOf } from "@/lib/library/albums";
import { useLibrary } from "@/store/library";
import { useUI } from "@/store/ui";
import { Menu, useMenu } from "../ui/Menu";

/**
 * Название трека — ссылка на его альбом. Если трек есть в нескольких альбомах/плейлистах —
 * выпадающее меню. Если нигде — обычный текст (клик уходит родителю).
 */
export function TrackTitle({ track, className }: { track: Track; className?: string }) {
  const router = useRouter();
  const playlists = useLibrary((l) => l.data.playlists);
  const menu = useMenu({ place: "above" });
  const places = placesOf(track, { playlists });

  if (!places.length) return <div className={className}>{track.title}</div>;

  const go = (href: string) => {
    useUI.getState().setFullscreen(false);
    router.push(href);
  };

  return (
    <>
      <div
        className={className}
        role="link"
        tabIndex={0}
        style={{ cursor: "pointer" }}
        title={places.length === 1 ? `${places[0].hint} «${places[0].label}»` : "Альбомы и плейлисты с этим треком"}
        onClick={(e) => {
          e.stopPropagation();
          if (places.length === 1) go(places[0].href);
          else menu.open(e);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          // несколько альбомов/плейлистов — открыть их список и с клавиатуры (аудит D-06)
          if (places.length === 1) go(places[0].href);
          else menu.open(e);
        }}
        onMouseEnter={(e) => (e.currentTarget.style.textDecoration = "underline")}
        onMouseLeave={(e) => (e.currentTarget.style.textDecoration = "")}
      >
        {track.title}
      </div>
      {menu.anchor && (
        <Menu
          anchor={menu.anchor}
          onClose={menu.close}
          items={places.map((p) => ({ label: `${p.hint}: ${p.label}`, icon: p.icon, onClick: () => go(p.href) }))}
        />
      )}
    </>
  );
}
