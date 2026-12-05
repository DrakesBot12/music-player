"use client";
import type { Track } from "@/lib/types";
import { useUI, type FullscreenPanel } from "@/store/ui";
import { Icon } from "../ui/Icon";
import { LyricsSearchPanel } from "../panels/LyricsSearchPanel";
import { SyncEditor } from "../panels/SyncEditor";
import { StyleEditor } from "../panels/StyleEditor";
import { BackgroundPanel } from "../panels/BackgroundPanel";
import s from "../panels/panels.module.css";

const TITLES: Record<Exclude<FullscreenPanel, null>, string> = {
  "lyrics-search": "Текст песни",
  sync: "Синхронизация",
  style: "Оформление текста",
  background: "Фон трека",
  "track-info": "О треке",
};

/** Выезжающая справа панель поверх полноэкранного плеера. */
export function SidePanels({ track, panel }: { track: Track; panel: FullscreenPanel }) {
  const close = () => useUI.getState().setPanel(null);
  const wide = panel === "sync";
  return (
    <aside className={`${s.drawer} ${panel ? s.drawerOpen : ""} ${wide ? s.drawerWide : ""}`} data-own-drop>
      {panel && (
        <>
          <div className={s.drawerHead}>
            <h3>{TITLES[panel]}</h3>
            <span className="muted ellipsis" style={{ fontSize: 12, flex: 1 }}>
              {track.title}
            </span>
            <button className="icon-btn" onClick={close} aria-label="Закрыть">
              <Icon name="close" />
            </button>
          </div>
          <div className={s.drawerBody} data-scroll>
            {panel === "lyrics-search" && <LyricsSearchPanel track={track} />}
            {panel === "sync" && <SyncEditor track={track} />}
            {panel === "style" && <StyleEditor track={track} />}
            {panel === "background" && <BackgroundPanel track={track} />}
          </div>
        </>
      )}
    </aside>
  );
}
