"use client";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { TrackList } from "@/components/track/TrackList";
import { Icon } from "@/components/ui/Icon";
import { nTracks } from "@/lib/plural";

export default function LikedPage() {
  const liked = useLibrary((l) => l.data.liked);
  const byId = useLibrary((l) => l.byId);
  const ids = liked.filter((id) => byId[id]);
  return (
    <div className="page fade-in">
      <h1>Мне нравится</h1>
      <div className="row" style={{ marginBottom: 20 }}>
        <button className="btn primary" onClick={() => usePlayer.getState().playList(ids, 0)} disabled={!ids.length}>
          <Icon name="play" size={16} /> Слушать
        </button>
        <span className="muted">{nTracks(ids.length)}</span>
      </div>
      <TrackList
        ids={ids}
        reorder={(from, to) =>
          useLibrary.getState().updateData((d) => {
            const list = d.liked.filter((id) => byId[id]);
            const [x] = list.splice(from, 1);
            list.splice(to, 0, x);
            d.liked = list;
          })
        }
        empty="Нажмите ♥ у трека — он появится здесь."
      />
    </div>
  );
}
