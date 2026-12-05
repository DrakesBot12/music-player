"use client";
import Link from "next/link";
import { useState } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { toast } from "@/store/ui";
import { parseList, matchTrack } from "@/lib/match";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import t from "@/components/track/track.module.css";
import { nTracks } from "@/lib/plural";

export default function PlaylistsPage() {
  const playlists = useLibrary((l) => l.data.playlists);
  const byId = useLibrary((l) => l.byId);
  const [importOpen, setImportOpen] = useState(false);
  const lib = useLibrary.getState();

  return (
    <div className="page fade-in">
      <h1>Плейлисты</h1>
      <div className="row" style={{ marginBottom: 24 }}>
        <button className="btn primary" onClick={() => lib.createPlaylist(`Плейлист ${playlists.length + 1}`)}>
          <Icon name="plus" size={16} /> Новый плейлист
        </button>
        <button className="btn" onClick={() => setImportOpen(true)}>
          <Icon name="upload" size={16} /> Импорт списка (из ЯМ и др.)
        </button>
      </div>
      {playlists.length === 0 && <div className="muted">Плейлистов пока нет.</div>}
      <div className={t.grid}>
        {playlists.map((p) => {
          const first = p.trackIds.map((id) => byId[id]).find(Boolean);
          return (
            <Link key={p.id} href={`/playlist/?id=${p.id}`} className={t.card}>
              <div className={t.cardCover}>
                <Cover track={first} size="100%" radius={12} />
                <span
                  className={`play-btn ${t.cardPlay}`}
                  onClick={(e) => {
                    e.preventDefault();
                    usePlayer.getState().playList(p.trackIds.filter((id) => byId[id]));
                  }}
                >
                  <Icon name="play" size={20} />
                </span>
              </div>
              <div>
                <div className="ellipsis" style={{ fontWeight: 700 }}>{p.name}</div>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  {nTracks(p.trackIds.length)}{p.missing?.length ? ` · не хватает ${p.missing.length}` : ""}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
      {importOpen && <ImportListModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function ImportListModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("Мне нравится (ЯМ)");
  const [text, setText] = useState("");
  const tracks = useLibrary((l) => l.tracks);
  const items = parseList(text);
  const matched = items.map((it) => ({ it, track: matchTrack(it, tracks) }));
  const found = matched.filter((m) => m.track);

  const create = () => {
    const ids = [...new Set(found.map((m) => m.track!.id))];
    const p = useLibrary.getState().createPlaylist(name || "Импорт", ids);
    const missing = matched.filter((m) => !m.track).map((m) => m.it);
    if (missing.length)
      useLibrary.getState().updateData((d) => {
        const x = d.playlists.find((q) => q.id === p.id);
        if (x) x.missing = missing;
      });
    toast(`Плейлист создан: найдено ${ids.length}, не хватает ${missing.length}`);
    onClose();
  };

  return (
    <Modal title="Импорт списка треков" onClose={onClose} wide>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.55, fontSize: 13 }}>
        Вставьте список — по треку на строку, в виде <b>Исполнитель — Название</b>. Список можно скопировать из ЯМ или из сервисов экспорта
        плейлистов. Приложение найдёт эти треки в вашей библиотеке; сами аудиофайлы нужно добавить отдельно — недостающие будут показаны в плейлисте.
      </p>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Название плейлиста" style={{ marginBottom: 10 }} />
      <textarea className="input" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={"КАТЯ ЛУПП — Плюшевый мишка\nCharli xcx — 360\n..."} />
      {items.length > 0 && (
        <div className="muted" style={{ margin: "10px 0", fontSize: 13 }}>
          Строк: {items.length} · нашлось в библиотеке: <b style={{ color: "var(--text)" }}>{found.length}</b> · не хватает: {items.length - found.length}
        </div>
      )}
      <button className="btn primary" onClick={create} disabled={!items.length}>
        Создать плейлист
      </button>
    </Modal>
  );
}
