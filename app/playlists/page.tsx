"use client";
import Link from "next/link";
import { useState } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { PlaylistCover } from "@/components/playlist/PlaylistCover";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import { ownPlayStyle } from "@/components/theme";
import t from "@/components/track/track.module.css";
import { nTracks } from "@/lib/plural";
import { Seg } from "@/components/panels/controls";
import { Shelf } from "@/components/playlist/Shelf";
import { usePrefs } from "@/store/prefs";
import { ImportListModal } from "@/components/playlist/ImportList";

export default function PlaylistsPage() {
  const playlists = useLibrary((l) => l.data.playlists);
  const byId = useLibrary((l) => l.byId);
  const [importOpen, setImportOpen] = useState(false);
  const shelf = usePrefs((p) => p.shelf);
  const lib = useLibrary.getState();

  return (
    <div className="page fade-in">
      <h1>Плейлисты</h1>
      <div className="row" style={{ marginBottom: 24 }}>
        <button className="btn primary" onClick={() => lib.createPlaylist(`Плейлист ${playlists.length + 1}`)}>
          <Icon name="plus" size={16} /> Новый плейлист
        </button>
        <button className="btn" onClick={() => setImportOpen(true)}>
          <Icon name="upload" size={16} /> Импорт из ЯМ
        </button>
        <span className="grow" />
        <Seg
          value={shelf ? "shelf" : "grid"}
          options={[
            ["grid", "Сетка"],
            ["shelf", "Полка"],
          ]}
          onChange={(v) => usePrefs.getState().setVinyl({ shelf: v === "shelf" })}
        />
      </div>
      {shelf && <Shelf />}
      {!shelf && playlists.length === 0 && (
        <EmptyState icon="list" title="Плейлистов пока нет" text="Соберите свой или перенесите плейлист из Яндекс Музыки по ссылке.">
          <button className="btn primary" onClick={() => lib.createPlaylist("Плейлист 1")}>
            <Icon name="plus" size={16} /> Новый плейлист
          </button>
        </EmptyState>
      )}
      <div className={t.grid}>
        {(shelf ? [] : playlists).map((p) => {
          const first = p.trackIds.map((id) => byId[id]).find(Boolean);
          return (
            <div key={p.id} className={t.card}>
              <div className={t.cardCover}>
                <PlaylistCover playlist={p} size="100%" />
                <button
                  className={`play-btn ${t.cardPlay}`}
                  style={ownPlayStyle(first?.color)}
                  aria-label={`Играть: ${p.name}`}
                  onClick={() => usePlayer.getState().playList(p.trackIds.filter((id) => byId[id]))}
                >
                  <Icon name="play" size={20} />
                </button>
              </div>
              <div>
                <Link href={`/playlist/?id=${p.id}`} className={`ellipsis ${t.cardLink}`} style={{ fontWeight: 700, display: "block" }}>{p.name}</Link>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  {p.kind === "album" ? "Альбом · " : ""}
                  {nTracks(p.trackIds.length)}{p.missing?.length ? ` · не хватает ${p.missing.length}` : ""}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {importOpen && <ImportListModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}
