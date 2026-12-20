"use client";
import { useState } from "react";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { fetchImage, searchItunes, searchMusicBrainz, type OnlineMeta } from "@/lib/online/search";
import { Modal } from "../ui/Modal";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { formatDur } from "../hooks";
import f from "../forms.module.css";

export function TrackInfoModal({ track, onClose }: { track: Track; onClose: () => void }) {
  const lib = useLibrary.getState();
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [album, setAlbum] = useState(track.album ?? "");
  const [found, setFound] = useState<OnlineMeta[] | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    await lib.updateTrack(track.id, { title: title.trim() || track.title, artist: artist.trim(), album: album.trim() || undefined });
    toast("Сохранено");
    onClose();
  };

  const pickCover = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (await lib.setCover(track.id, file)) toast("Обложка обновлена");
    } catch (e) {
      toast(`Обложка не сохранилась: ${(e as Error).message}`);
    }
  };

  const search = async () => {
    setBusy(true);
    try {
      const [a, b] = await Promise.allSettled([searchItunes(`${artist} ${title}`), searchMusicBrainz(title, artist)]);
      setFound([...(a.status === "fulfilled" ? a.value : []), ...(b.status === "fulfilled" ? b.value : [])]);
    } finally {
      setBusy(false);
    }
  };

  const apply = async (m: OnlineMeta, withCover: boolean) => {
    setTitle(m.title);
    setArtist(m.artist);
    if (m.album) setAlbum(m.album);
    if (withCover && m.artwork) {
      if (!lib.canEdit()) return toast("Облако ещё не подтвердило вход — попробуйте чуть позже");
      try {
        if (await lib.setCover(track.id, await fetchImage(m.artwork))) toast("Обложка из интернета сохранена");
      } catch {
        toast("Эту обложку скачать не получилось — попробуйте другую");
      }
    }
  };

  return (
    <Modal title="О треке" onClose={onClose} wide>
      <div className={f.infoGrid}>
        <div>
          <Cover track={track} full size="100%" radius={14} style={{ height: "auto" }} />
          <label className="btn small" style={{ marginTop: 10, width: "100%" }}>
            <Icon name="upload" size={16} /> Своя обложка
            <input type="file" accept="image/*" hidden onChange={(e) => pickCover(e.target.files?.[0])} />
          </label>
        </div>
        <div className={f.stack}>
          <div>
            <span className="label">Название</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <span className="label">Исполнитель</span>
            <input className="input" value={artist} onChange={(e) => setArtist(e.target.value)} />
          </div>
          <div>
            <span className="label">Альбом</span>
            <input className="input" value={album} onChange={(e) => setAlbum(e.target.value)} />
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            Папка: <b>{track.id}</b> · {formatDur(track.duration)} · файл {track.audioFile}
          </div>
          <div className="row">
            <button className="btn primary" onClick={save}>
              Сохранить
            </button>
            <button className="btn" onClick={search} disabled={busy}>
              <Icon name="globe" size={16} /> {busy ? "Ищу…" : "Найти в интернете"}
            </button>
          </div>
        </div>
      </div>

      {found && (
        <div className={f.results}>
          {found.length === 0 && <div className="muted">Ничего не нашлось.</div>}
          {found.map((m, i) => (
            <div key={i} className={f.result}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {m.artworkSmall ? <img src={m.artworkSmall} alt="" className={f.resultImg} /> : <div className={f.resultImg} />}
              <div className="grow">
                <div className="ellipsis" style={{ fontWeight: 700 }}>{m.title}</div>
                <div className="muted ellipsis" style={{ fontSize: 12 }}>
                  {m.artist} {m.album ? `· ${m.album}` : ""} {m.duration ? `· ${formatDur(m.duration)}` : ""} · {m.source === "itunes" ? "iTunes" : "MusicBrainz"}
                </div>
              </div>
              <button className="btn small ghost" onClick={() => apply(m, false)}>Данные</button>
              {m.artwork && (
                <button className="btn small" onClick={() => apply(m, true)}>Данные + обложка</button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
