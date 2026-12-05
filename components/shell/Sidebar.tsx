"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useLibrary } from "@/store/library";
import { Icon } from "../ui/Icon";
import { Cover } from "../ui/Cover";
import { LyreMark } from "../ui/LyreMark";
import { VersionBadge } from "./WhatsNew";
import s from "./shell.module.css";
import { nTracks } from "@/lib/plural";

const NAV = [
  { href: "/", icon: "home", label: "Поток" },
  { href: "/search/", icon: "search", label: "Поиск" },
  { href: "/library/", icon: "library", label: "Треки" },
  { href: "/liked/", icon: "heart", label: "Мне нравится" },
  { href: "/playlists/", icon: "list", label: "Плейлисты" },
  { href: "/history/", icon: "history", label: "История" },
  { href: "/settings/", icon: "settings", label: "Настройки" },
];

export function Sidebar() {
  return (
    <Suspense fallback={<nav className={s.side} />}>
      <SidebarInner />
    </Suspense>
  );
}

function SidebarInner() {
  const path = usePathname();
  const params = useSearchParams();
  const playlists = useLibrary((st) => st.data.playlists);
  const count = useLibrary((st) => st.tracks.length);
  const kind = useLibrary((st) => st.kind);
  const progress = useLibrary((st) => st.progress);
  const importing = useLibrary((st) => st.importing);
  const createPlaylist = useLibrary((st) => st.createPlaylist);
  const norm = (p: string) => (p.endsWith("/") ? p : p + "/");

  return (
    <nav className={s.side}>
      <div className={s.logoRow}>
        <Link href="/" className={s.logo}>
          <span className={s.logoMark}>
            <LyreMark size={19} />
          </span>
          Лира
        </Link>
        <VersionBadge />
      </div>
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : norm(path).startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} className={`${s.nav} ${active ? s.active : ""} ${n.href === "/history/" ? s.desktopOnly : ""}`}>
            <Icon name={n.icon} size={20} />
            <span>{n.label}</span>
          </Link>
        );
      })}

      <div className={s.sideTitle}>
        Плейлисты
        <button className="icon-btn" style={{ width: 26, height: 26 }} title="Новый плейлист" onClick={() => createPlaylist(`Плейлист ${playlists.length + 1}`)}>
          <Icon name="plus" size={16} />
        </button>
      </div>
      {playlists.map((p) => (
        <Link
          key={p.id}
          href={`/playlist/?id=${p.id}`}
          className={`${s.plist} ${params.get("id") === p.id ? s.active : ""}`}
        >
          <PlaylistThumb cover={p.cover} trackIds={p.trackIds} />
          <span className="ellipsis">{p.name}</span>
        </Link>
      ))}

      <div className={s.sideFoot}>
        <Icon name={kind === "disk" ? "folder" : kind === "cloud" ? "music" : "globe"} size={14} />
        {importing
          ? `Импорт ${importing.done}/${importing.total}…`
          : progress && progress.total
            ? `Сканирую ${progress.done}/${progress.total}…`
            : `${nTracks(count)} · ${kind === "disk" ? "папка на диске" : kind === "cloud" ? "общая библиотека" : "в браузере"}`}
      </div>
    </nav>
  );
}

/** Обложка плейлиста: своя (из ЯМ), иначе — первого трека, иначе значок. */
function PlaylistThumb({ cover, trackIds }: { cover?: string; trackIds: string[] }) {
  const first = useLibrary((l) => trackIds.map((id) => l.byId[id]).find(Boolean));
  return (
    <span className={s.plistIcon}>
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt="" loading="lazy" />
      ) : first ? (
        <Cover track={first} size={36} radius={8} />
      ) : (
        <Icon name="music" size={16} />
      )}
    </span>
  );
}
