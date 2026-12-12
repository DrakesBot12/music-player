"use client";
import { useEffect, useRef, useState } from "react";
import type { Playlist } from "@/lib/types";
import { getCoverUrl, useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { keepCover, setPlaylistCover, shrinkCover } from "@/lib/playlistCover";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { PlaylistCover } from "./PlaylistCover";
import s from "./playlist.module.css";

/** Картинка с компьютера → обложка; null — не картинка или браузер её не понял. */
export async function coverFromFile(file: Blob | null | undefined): Promise<string | null> {
  if (!file) return null;
  try {
    return await shrinkCover(file);
  } catch {
    toast("Не получилось открыть эту картинку. Подойдут JPG, PNG и WebP");
    return null;
  }
}

export function patchPlaylist(id: string, fn: (p: Playlist) => void) {
  useLibrary.getState().updateData((d) => {
    const p = d.playlists.find((x) => x.id === id);
    if (p) fn(p);
  });
}

/** Сколько обложек треков предлагаем на выбор */
const CHOICES = 24;

/** Окно «Редактировать»: название и обложка. */
export function PlaylistEditor({ playlist: p, onClose }: { playlist: Playlist; onClose: () => void }) {
  const byId = useLibrary((l) => l.byId);
  const [name, setName] = useState(p.name);
  const [cover, setCover] = useState(p.cover);
  const file = useRef<HTMLInputElement>(null);
  const tracks = p.trackIds.map((id) => byId[id]).filter((t) => t?.coverFile);
  // у альбома обложка одна на все треки — повторы не показываем
  const choices = tracks.filter((t, i) => !t.album || tracks.findIndex((x) => x.album === t.album) === i).slice(0, CHOICES);
  const ym = p.coverYm ?? (p.cover?.startsWith("http") ? p.cover : undefined);

  const take = async (b: Blob | null | undefined) => {
    const c = await coverFromFile(b);
    if (c) setCover(c);
  };
  // картинку можно просто вставить из буфера
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (!f) return;
      e.preventDefault();
      void take(f);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  });

  return (
    <Modal title={p.kind === "album" ? "Редактировать альбом" : "Редактировать плейлист"} onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          patchPlaylist(p.id, (x) => {
            x.name = name.trim() || x.name;
            if (cover !== p.cover) setPlaylistCover(x, cover ?? null);
          });
          onClose();
        }}
      >
        <div className={s.edit}>
          <PlaylistCover playlist={{ cover, trackIds: p.trackIds }} size={200} radius={16} full />
          <div className={s.fields}>
            <label>
              <span>Название</span>
              <input className="input" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className={s.coverBtns}>
              <button type="button" className="btn" onClick={() => file.current?.click()}>
                <Icon name="image" size={16} /> Выбрать картинку
              </button>
              {ym && cover === undefined && (
                <button type="button" className="btn" onClick={async () => setCover(await keepCover(ym))}>
                  <Icon name="undo" size={16} /> Вернуть из ЯМ
                </button>
              )}
              {cover && (
                <button type="button" className="btn ghost" onClick={() => setCover(undefined)}>
                  <Icon name="trash" size={16} /> Убрать обложку
                </button>
              )}
            </div>
            <p className={s.hint}>Картинку можно вставить и сочетанием Ctrl+V. Без своей обложки показывается обложка первого трека.</p>
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void take(e.target.files?.[0]).then(() => (e.target.value = ""))} />
          </div>
        </div>
        {choices.length > 0 && (
          <section>
            <h4 className={s.pickHead}>Или обложка трека</h4>
            <div className={s.pick}>
              {choices.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  title={`${t.title} — ${t.artist}`}
                  aria-label={`Обложка трека «${t.title}»`}
                  onClick={async () => {
                    const url = await getCoverUrl(t).catch(() => null);
                    await take(url ? await fetch(url).then((r) => r.blob()).catch(() => null) : null);
                  }}
                >
                  <Cover track={t} size="100%" radius={10} lazy />
                </button>
              ))}
            </div>
          </section>
        )}
        <div className={s.foot}>
          <button type="button" className="btn ghost" onClick={onClose}>
            Отмена
          </button>
          <button type="submit" className="btn primary">
            <Icon name="check" size={16} /> Сохранить
          </button>
        </div>
      </form>
    </Modal>
  );
}
