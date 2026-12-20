"use client";
import { useState } from "react";
import type { Track } from "@/lib/types";
import { ArtistLinks } from "./ArtistLinks";
import { TrackMenu } from "./TrackMenu";
import { menuJustClosedBy, type MenuAnchor } from "../ui/Menu";
import { TrackTitle } from "./TrackTitle";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { ownPlayStyle } from "../theme";
import s from "./track.module.css";

export function TrackCards({ ids, from }: { ids: string[]; from: string }) {
  const byId = useLibrary((l) => l.byId);
  const tracks = ids.map((id) => byId[id]).filter(Boolean);
  const valid = tracks.map((t) => t.id);
  const [menu, setMenu] = useState<{ track: Track; anchor: MenuAnchor } | null>(null);
  return (
    <div className={s.grid}>
      {tracks.map((t) => (
        <div
          key={t.id}
          className={`${s.card} ${menu?.track.id === t.id ? s.cardOpen : ""}`}
          onClick={(e) => e.detail < 2 && usePlayer.getState().playId(t.id, valid, false, from)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ track: t, anchor: { x: e.clientX, y: e.clientY } });
          }}
        >
          <div className={s.cardCover}>
            <Cover track={t} size="100%" radius={12} />
            {/* нажатие всплывает до карточки — она и включает трек */}
            <button className={`play-btn ${s.cardPlay}`} style={ownPlayStyle(t.color)} aria-label={`Играть: ${t.title}`}>
              <Icon name="play" size={20} />
            </button>
            <button
              className={s.cardMore}
              aria-label="Ещё"
              title="Ещё"
              onClick={(e) => {
                e.stopPropagation();
                if (menuJustClosedBy(e.currentTarget)) return;
                const r = e.currentTarget.getBoundingClientRect();
                setMenu({ track: t, anchor: { x: r.right - 230, y: r.bottom + 4 } });
              }}
            >
              <Icon name="more" size={18} />
            </button>
          </div>
          <div>
            <TrackTitle track={t} className={`${s.cardTitle} ellipsis`} />
            <ArtistLinks artist={t.artist} className="ellipsis muted" />
          </div>
        </div>
      ))}
      {menu && <TrackMenu track={menu.track} anchor={menu.anchor} onClose={() => setMenu(null)} />}
    </div>
  );
}
