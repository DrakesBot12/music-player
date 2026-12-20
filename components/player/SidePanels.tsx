"use client";
import { PHONE } from "@/lib/phone";
import { useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { useUI, type FullscreenPanel } from "@/store/ui";
import { Icon } from "../ui/Icon";
import { useMediaQuery } from "../hooks";
import { ResetSlot } from "../panels/controls";
import { LyricsSearchPanel } from "../panels/LyricsSearchPanel";
import { SyncEditor } from "../panels/sync/SyncEditor";
import { StyleEditor } from "../panels/style/StyleEditor";
import { BackgroundPanel } from "../panels/BackgroundPanel";
import { SoundPanel } from "../panels/SoundPanel";
import s from "../panels/panels.module.css";

const TITLES: Record<Exclude<FullscreenPanel, null>, string> = {
  "lyrics-search": "Текст песни",
  sync: "Синхронизация",
  style: "Оформление текста",
  background: "Фон",
  sound: "Звук",
  "track-info": "О треке",
};

/** Выезжающая справа панель поверх полноэкранного плеера. */
export function SidePanels({ track, panel }: { track: Track; panel: FullscreenPanel }) {
  const close = () => useUI.getState().setPanel(null);
  const wide = panel === "sync";
  const isMobile = useMediaQuery(PHONE);
  const box = useRef<HTMLElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  /** Где верх шторки на телефоне (px от верха экрана); null — как по умолчанию */
  const [top, setTop] = useState<number | null>(null);
  const drag = useRef<{ y: number; top: number; t: number; last: number } | null>(null);

  // Шторку на телефоне тянут за шапку: вверх-вниз; утянули низко или смахнули — закрылась.
  const onDown = (e: React.PointerEvent) => {
    if (!isMobile || (e.target as HTMLElement).closest("button")) return;
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    drag.current = { y: e.clientY, top: r.top, t: performance.now(), last: r.top };
    el.style.transition = "none";
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = box.current;
    if (!d || !el) return;
    const next = Math.max(8, Math.min(window.innerHeight - 90, d.top + e.clientY - d.y));
    d.last = next;
    el.style.top = `${next}px`;
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = box.current;
    drag.current = null;
    if (!d || !el) return;
    el.style.transition = "";
    const v = (e.clientY - d.y) / Math.max(1, performance.now() - d.t); // px/мс
    if (d.last > window.innerHeight * 0.75 || (v > 0.9 && e.clientY - d.y > 60)) {
      el.style.top = "";
      setTop(null);
      close();
      return;
    }
    setTop(d.last);
  };

  return (
    <aside
      ref={box}
      className={`${s.drawer} ${panel ? s.drawerOpen : ""} ${wide ? s.drawerWide : ""}`}
      style={isMobile && top != null ? { top } : undefined}
      data-own-drop
    >
      {panel && (
        <>
          <div className={s.drawerHead} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <span className={s.grabber} aria-hidden />
            <h3>{TITLES[panel]}</h3>
            <span className="muted ellipsis" style={{ fontSize: 12, flex: 1 }}>
              {track.title}
            </span>
            <span ref={setSlot} className={s.resetSlot} />
            <button className="icon-btn" onClick={close} aria-label="Закрыть">
              <Icon name="close" />
            </button>
          </div>
          <ResetSlot.Provider value={slot}>
            <div className={s.drawerBody} data-scroll>
              {panel === "lyrics-search" && <LyricsSearchPanel track={track} />}
              {panel === "sync" && <SyncEditor track={track} />}
              {panel === "style" && <StyleEditor track={track} />}
              {panel === "background" && <BackgroundPanel key={track.id} track={track} />}
              {panel === "sound" && <SoundPanel key={track.id} track={track} />}
            </div>
          </ResetSlot.Provider>
        </>
      )}
    </aside>
  );
}
