"use client";
import { useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "../../ui/Icon";
import s from "./shell.module.css";

type Nav = EventTarget & { canGoBack: boolean; canGoForward: boolean };
const api = () => (window as unknown as { navigation?: Nav }).navigation;

const watch = (cb: () => void) => {
  const n = api();
  n?.addEventListener("currententrychange", cb);
  return () => n?.removeEventListener("currententrychange", cb);
};
/** Куда можно пойти: 1 — назад, 2 — вперёд. Браузер не говорит — обе стрелки живые */
const ways = () => {
  const n = api();
  return n ? (n.canGoBack ? 1 : 0) + (n.canGoForward ? 2 : 0) : 3;
};

/** Страницы из меню: стрелки там не нужны, меню и так под рукой */
const ROOTS = new Set(["", "/search", "/library", "/liked", "/playlists", "/settings"]);
/** Эти есть только в боковой панели компьютера, на телефоне с них нужна стрелка «назад» */
const SIDE = new Set(["/history", "/year"]);

/** Стрелки «назад» и «вперёд» по открытым страницам. На телефоне — только «назад» и только на вложенных */
export function NavArrows() {
  const router = useRouter();
  const path = usePathname().replace(/\/$/, "");
  const root = ROOTS.has(path) ? "menu" : SIDE.has(path) ? "side" : undefined;
  const can = useSyncExternalStore(watch, ways, () => 0);
  return (
    <nav className={s.arrows} data-root={root} aria-label="По открытым страницам">
      <button onClick={() => router.back()} disabled={!(can & 1)} aria-label="Назад" title="Назад (Alt+←)">
        <Icon name="left" size={20} />
      </button>
      <button onClick={() => router.forward()} disabled={!(can & 2)} aria-label="Вперёд" title="Вперёд (Alt+→)">
        <Icon name="right" size={20} />
      </button>
    </nav>
  );
}
