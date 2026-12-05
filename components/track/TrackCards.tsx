"use client";
import { ArtistLinks } from "./ArtistLinks";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import s from "./track.module.css";

export function TrackCards({ ids }: { ids: string[] }) {
  const byId = useLibrary((l) => l.byId);
  const tracks = ids.map((id) => byId[id]).filter(Boolean);
  const valid = tracks.map((t) => t.id);
  return (
    <div className={s.grid}>
      {tracks.map((t) => (
        <div key={t.id} className={s.card} onClick={() => usePlayer.getState().playId(t.id, valid)}>
          <div className={s.cardCover}>
            <Cover track={t} size="100%" radius={12} />
            <span className={`play-btn ${s.cardPlay}`}>
              <Icon name="play" size={20} />
            </span>
          </div>
          <div>
            <div className="ellipsis" style={{ fontWeight: 700 }}>{t.title}</div>
            <ArtistLinks artist={t.artist} className="ellipsis muted" />
          </div>
        </div>
      ))}
    </div>
  );
}
