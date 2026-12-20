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
import { useCollection } from "@/components/playlist/collection";
import { Seg } from "@/components/panels/controls";
import { Shelf } from "@/components/playlist/Shelf";
import { usePrefs } from "@/store/prefs";
import { useTouch } from "@/components/hooks";
import { ImportListModal } from "@/components/playlist/ImportList";

export default function PlaylistsPage() {
  const playlists = useLibrary((l) => l.data.playlists);
  const all = useCollection();
  const [importOpen, setImportOpen] = useState(false);
  const shelf = usePrefs((p) => p.shelf);
  const touch = useTouch();
  const lib = useLibrary.getState();

  return (
    <div className="page fade-in">
      <h1>Плейлисты</h1>
      <div className="row" style={{ marginBottom: 24 }}>
        <button className="btn primary" onClick={() => lib.createPlaylist(`Плейлист ${playlists.length + 1}`)}>
          <Icon name="plus" size={16} /> Новый плейлист
        </button>
        <button className="btn" onClick={() => setImportOpen(true)}>
          <Icon name="upload" size={16} /> {touch ? "Импорт списком" : "Импорт из ЯМ"}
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
      {!shelf && all.length === 0 && (
        <EmptyState icon="list" title="Плейлистов пока нет" text={touch ? "Соберите свой или вставьте список песен." : "Соберите свой или перенесите плейлист из Яндекс Музыки по ссылке."}>
          <button className="btn primary" onClick={() => lib.createPlaylist("Плейлист 1")}>
            <Icon name="plus" size={16} /> Новый плейлист
          </button>
        </EmptyState>
      )}
      <div className={t.grid}>
        {!shelf &&
          all.map((it) => (
            <div key={it.key} className={t.card}>
              <div className={t.cardCover}>
                <PlaylistCover playlist={it.list} size="100%" />
                <button
                  className={`play-btn ${t.cardPlay}`}
                  style={ownPlayStyle(it.first?.color)}
                  aria-label={`Играть: ${it.name}`}
                  disabled={!it.ids.length}
                  onClick={() => usePlayer.getState().playList(it.ids, 0, false, it.href)}
                >
                  <Icon name="play" size={20} />
                </button>
              </div>
              <div>
                <Link href={it.href} className={`ellipsis ${t.cardLink}`} style={{ fontWeight: 700, display: "block" }}>{it.name}</Link>
                <div className="muted ellipsis" style={{ fontSize: 13, marginTop: 2 }}>{it.sub}</div>
              </div>
            </div>
          ))}
      </div>
      {importOpen && <ImportListModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}
