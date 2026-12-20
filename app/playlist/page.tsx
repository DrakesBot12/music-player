"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { MissingTracks } from "@/components/track/MissingTracks";
import { TrackList } from "@/components/track/TrackList";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import Link from "next/link";
import { nTracks } from "@/lib/plural";
import { reorderVisible } from "@/lib/library/mergeShared";
import { ymUrl } from "@/lib/online/ym";
import { saveLinkedCover, setPlaylistCover } from "@/lib/playlistCover";
import { PlaylistCover } from "@/components/playlist/PlaylistCover";
import { coverFromFile, patchPlaylist, PlaylistEditor } from "@/components/playlist/PlaylistEditor";
import s from "@/components/playlist/playlist.module.css";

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
  const [renaming, setRenaming] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const lib = useLibrary.getState();
  // импортированные раньше хранят ссылку — сохраняем картинку себе
  const link = p?.cover?.startsWith("http") ? p.cover : null;
  useEffect(() => {
    if (id && link && useLibrary.getState().canEdit()) void saveLinkedCover(link, (fn) => patchPlaylist(id, fn));
  }, [id, link]);

  if (!p)
    return (
      <div className="page">
        <EmptyState icon="list" title="Плейлист не найден" text="Возможно, его удалили.">
          <Link href="/playlists/" className="btn primary">
            <Icon name="list" size={16} /> Все плейлисты
          </Link>
        </EmptyState>
      </div>
    );
  const ids = p.trackIds.filter((x) => byId[x]);

  return (
    <div className="page fade-in">
      <header className={s.head}>
        <button className={s.cover} onClick={() => file.current?.click()} aria-label="Изменить обложку">
          <PlaylistCover playlist={p} size="clamp(160px, 17vw, 220px)" radius={16} full />
          <span className={s.change}>Изменить обложку</span>
        </button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const input = e.target;
            const cover = await coverFromFile(input.files?.[0]);
            input.value = "";
            if (cover) patchPlaylist(p.id, (x) => setPlaylistCover(x, cover));
          }}
        />
        <div className={s.info}>
          <div className={s.kind}>{p.kind === "album" ? "Альбом" : "Плейлист"}</div>
          {renaming ? (
            <input
              className={s.titleInput}
              autoFocus
              aria-label="Название"
              maxLength={200}
              defaultValue={p.name}
              onFocus={(e) => e.target.select()}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== p.name) patchPlaylist(p.id, (x) => (x.name = name));
                setRenaming(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.value = p.name;
                if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
              }}
            />
          ) : (
            <h1 className={s.title} onClick={() => setRenaming(true)} title="Нажмите, чтобы переименовать">
              {p.name}
            </h1>
          )}
          <div className={s.meta}>
            {p.owner && `${p.owner} · `}
            {nTracks(ids.length)}
            {ymUrl(p.source) && (
              <>
                {" · "}
                <a href={ymUrl(p.source)!} target="_blank" rel="noreferrer">
                  Открыть в Яндекс Музыке
                </a>
              </>
            )}
          </div>
          <div className={s.actions}>
            <button className="btn primary" onClick={() => usePlayer.getState().playList(ids, 0)} disabled={!ids.length}>
              <Icon name="play" size={16} /> Слушать
            </button>
            <button className="btn" onClick={() => setEditing(true)}>
              <Icon name="edit" size={16} /> Редактировать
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
          </div>
        </div>
      </header>
      {editing && <PlaylistEditor playlist={p} onClose={() => setEditing(false)} />}
      <TrackList
        ids={ids}
        playlistId={p.id}
        reorder={(from, to) =>
          lib.updateData((d) => {
            const x = d.playlists.find((q) => q.id === p.id);
            if (x) x.trackIds = reorderVisible(x.trackIds, (t) => !!byId[t], from, to);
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
