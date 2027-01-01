"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useLibrary } from "@/store/library/index";
import { Icon } from "../../ui/Icon";
import { Cover } from "../../ui/Cover";
import { LiraLogo } from "../../ui/LiraLogo";
import { usePrefs } from "@/store/prefs";
import { useUI } from "@/store/ui";
import { VersionBadge } from "../messages/WhatsNew";
import s from "./shell.module.css";
import { nTracks } from "@/lib/plural";
import { statsHere } from "@/lib/stats/base";
import { yearOnShow } from "@/lib/stats/year";

/** short — подпись в нижнем меню телефона, где место только одному слову */
const NAV: { href: string; icon: string; label: string; short?: string }[] = [
  { href: "/", icon: "home", label: "Моя волна", short: "Волна" },
  { href: "/search/", icon: "search", label: "Что послушать", short: "Слушать" },
  { href: "/library/", icon: "library", label: "Треки" },
  { href: "/liked/", icon: "heart", label: "Мне нравится", short: "Любимое" },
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
  const collapsed = usePrefs((p) => p.sidebarCollapsed);
  // под полноэкранным плеером панель недоступна и с клавиатуры
  const covered = useUI((u) => u.fullscreen);
  // «Итоги» — только в конце года и только на компьютере (там, где их считали)
  const [year] = useState(() => (statsHere() ? yearOnShow() : null));
  const nav = year ? [...NAV.slice(0, -1), { href: "/year/", icon: "sparkle", label: `Итоги ${year}` }, NAV[NAV.length - 1]] : NAV;
  const toggle = () => usePrefs.getState().setSidebarCollapsed(!collapsed);

  return (
    <nav className={s.side} inert={covered}>
      <div className={s.logoRow}>
        <Link href="/" className={s.logo} title="Лира">
          <LiraLogo size={30} className={s.logoTile} />
          <span className={s.collapsible}>Лира</span>
        </Link>
        <span className={`${s.collapsible} ${s.versionWrap}`}>
          <VersionBadge />
        </span>
        <button
          className={`icon-btn ${s.collapseBtn}`}
          onClick={toggle}
          title={collapsed ? "Развернуть панель" : "Свернуть панель"}
          aria-label={collapsed ? "Развернуть панель" : "Свернуть панель"}
        >
          <Icon name={collapsed ? "right" : "left"} size={18} />
        </button>
      </div>
      {nav.map((n) => {
        const active =
          n.href === "/" ? path === "/" : norm(path).startsWith(n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            className={`${s.nav} ${active ? s.active : ""} ${n.href === "/history/" || n.href === "/year/" ? s.desktopOnly : ""}`}
            title={collapsed ? n.label : undefined}
          >
            <Icon name={n.icon} size={20} />
            <span className={s.navLabel}>
              <span className={s.navFull}>{n.label}</span>
              <span className={s.navShort}>{n.short ?? n.label}</span>
            </span>
            {n.href === "/search/" && !collapsed && (
              <kbd className={s.navKey} title="Быстрая команда: найти или сделать что угодно из любого места">
                Ctrl K
              </kbd>
            )}
          </Link>
        );
      })}

      <div className={s.sideTitle}>
        <Link href="/playlists/" className={`${s.collapsible} ${s.sideTitleLink}`}>
          Плейлисты
        </Link>
        <button
          className="icon-btn"
          style={{ width: 26, height: 26 }}
          title="Новый плейлист"
          onClick={() => createPlaylist(`Плейлист ${playlists.length + 1}`)}
        >
          <Icon name="plus" size={16} />
        </button>
      </div>
      {playlists.map((p) => (
        <Link
          key={p.id}
          href={`/playlist/?id=${p.id}`}
          className={`${s.plist} ${params.get("id") === p.id ? s.active : ""}`}
          title={collapsed ? p.name : undefined}
        >
          <PlaylistThumb cover={p.cover} trackIds={p.trackIds} />
          <span className={`ellipsis ${s.collapsible}`}>{p.name}</span>
        </Link>
      ))}

      <div className={s.sideFoot}>
        <Icon
          name={
            kind === "disk" ? "folder" : kind === "cloud" ? "music" : "globe"
          }
          size={14}
        />
        <span className={s.collapsible}>
          {importing
            ? `Импорт ${importing.done}/${importing.total}…`
            : progress && progress.total
              ? `Сканирую ${progress.done}/${progress.total}…`
              : `${nTracks(count)} · ${kind === "disk" ? "папка на диске" : kind === "cloud" ? "облако" : "в браузере"}`}
        </span>
      </div>
    </nav>
  );
}

/** Обложка плейлиста: своя (из ЯМ), иначе — первого трека, иначе значок. */
function PlaylistThumb({
  cover,
  trackIds,
}: {
  cover?: string;
  trackIds: string[];
}) {
  const first = useLibrary((l) =>
    trackIds.map((id) => l.byId[id]).find(Boolean),
  );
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
