"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { MissingTracks } from "@/components/track/MissingTracks";
import { TrackList } from "@/components/track/TrackList";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import Link from "next/link";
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
  const [editing, setEditing] = useState(false);
  const lib = useLibrary.getState();

  if (!p) return <div className="page">Плейлист не найден.</div>;
  const ids = p.trackIds.filter((x) => byId[x]);

  return (
    <div className="page fade-in">
      {(p.cover || p.kind) && (
        <div className="row" style={{ gap: 20, alignItems: "flex-end", marginBottom: 8 }}>
          {p.cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.cover} alt="" width={160} height={160} style={{ borderRadius: 14, objectFit: "cover", boxShadow: "0 12px 40px rgba(0,0,0,.4)" }} />
          )}
          <div className="muted" style={{ fontSize: 13, paddingBottom: 6 }}>
            <div style={{ textTransform: "uppercase", letterSpacing: "0.08em", fontSize: 12 }}>{p.kind === "album" ? "Альбом" : "Плейлист"}</div>
            {p.owner && <div style={{ marginTop: 4 }}>{p.owner}</div>}
            {p.source && (
              <a href={p.source} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>
                открыть в Яндекс Музыке
              </a>
            )}
          </div>
        </div>
      )}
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
        empty={
          <EmptyState icon="list" title="В плейлисте пока пусто" text="Добавляйте треки через меню «⋯» у трека → «Добавить в плейлист».">
            <Link className="btn primary" href="/library/">
            <Icon name="music" size={16} /> Открыть треки
          </Link>
          </EmptyState>
        }
      />
      {!!p.missing?.length && (
        <>
          <h2>Нет в библиотеке ({p.missing.length})</h2>
          <p className="muted" style={{ fontSize: 13 }}>
            Скачайте эти треки сами и добавьте файлы — они сразу встанут в плейлист. Лупа откроет трек в Яндекс Музыке.
          </p>
          <MissingTracks playlistId={p.id} />
        </>
      )}
    </div>
  );
}
