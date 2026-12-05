"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { matchTrack } from "@/lib/match";
import { TrackList } from "@/components/track/TrackList";
import { Icon } from "@/components/ui/Icon";
import { nTracks } from "@/lib/plural";

export default function PlaylistPage() {
  return (
    <Suspense>
      <PlaylistInner />
    </Suspense>
  );
}

function PlaylistInner() {
  const id = useSearchParams().get("id");
  const router = useRouter();
  const p = useLibrary((l) => l.data.playlists.find((x) => x.id === id));
  const byId = useLibrary((l) => l.byId);
  const tracks = useLibrary((l) => l.tracks);
  const [editing, setEditing] = useState(false);
  const lib = useLibrary.getState();

  if (!p) return <div className="page">Плейлист не найден.</div>;
  const ids = p.trackIds.filter((x) => byId[x]);

  const recheckMissing = () =>
    lib.updateData((d) => {
      const x = d.playlists.find((q) => q.id === p.id);
      if (!x?.missing) return;
      const still: typeof x.missing = [];
      for (const m of x.missing) {
        const t = matchTrack(m, tracks);
        if (t && !x.trackIds.includes(t.id)) x.trackIds.push(t.id);
        else if (!t) still.push(m);
      }
      x.missing = still;
    });

  return (
    <div className="page fade-in">
      {editing ? (
        <input
          className="input"
          autoFocus
          defaultValue={p.name}
          style={{ fontSize: 28, height: 56, fontWeight: 800, marginBottom: 24, maxWidth: 600 }}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name)
              lib.updateData((d) => {
                const x = d.playlists.find((q) => q.id === p.id);
                if (x) x.name = name;
              });
            setEditing(false);
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      ) : (
        <h1 onDoubleClick={() => setEditing(true)} title="Двойной клик — переименовать">
          {p.name}
        </h1>
      )}
      <div className="row" style={{ marginBottom: 20, flexWrap: "wrap" }}>
        <button className="btn primary" onClick={() => usePlayer.getState().playList(ids, 0)} disabled={!ids.length}>
          <Icon name="play" size={16} /> Слушать
        </button>
        <button className="btn" onClick={() => setEditing(true)}>
          <Icon name="edit" size={16} /> Переименовать
        </button>
        <button
          className="btn ghost danger"
          onClick={() => {
            if (!confirm(`Удалить плейлист «${p.name}»? Треки останутся в библиотеке.`)) return;
            lib.updateData((d) => {
              d.playlists = d.playlists.filter((x) => x.id !== p.id);
            });
            router.push("/playlists/");
          }}
        >
          <Icon name="trash" size={16} /> Удалить
        </button>
        <span className="muted">{nTracks(ids.length)}</span>
      </div>
      <TrackList
        ids={ids}
        playlistId={p.id}
        reorder={(from, to) =>
          lib.updateData((d) => {
            const x = d.playlists.find((q) => q.id === p.id);
            if (!x) return;
            const list = x.trackIds.filter((t) => byId[t]);
            const [moved] = list.splice(from, 1);
            list.splice(to, 0, moved);
            x.trackIds = list;
          })
        }
        empty="Добавляйте треки через меню «…» → «Добавить в плейлист»."
      />
      {!!p.missing?.length && (
        <>
          <h2>Нет в библиотеке ({p.missing.length})</h2>
          <p className="muted" style={{ fontSize: 13 }}>
            Добавьте аудиофайлы этих треков и нажмите «Проверить снова» — они сами встанут в плейлист.
          </p>
          <button className="btn small" onClick={recheckMissing} style={{ marginBottom: 12 }}>
            Проверить снова
          </button>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {p.missing.map((m, i) => (
              <div key={i} className="muted" style={{ fontSize: 14 }}>
                {m.artist ? `${m.artist} — ` : ""}
                {m.title}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
