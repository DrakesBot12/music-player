"use client";
import { useState } from "react";
import { expandZips, fromFileList } from "@/lib/library/drop";
import { matchTrack } from "@/lib/library/match";
import type { Playlist } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { Icon } from "../ui/Icon";
import { importFrom } from "./importFrom";

/** Найти в библиотеке недостающие треки плейлиста и поставить их в конец. Возвращает, сколько ещё не хватает. */
function recheckMissing(pid: string): number {
  const lib = useLibrary.getState();
  let left = 0;
  lib.updateData((d) => {
    const x = d.playlists.find((q) => q.id === pid);
    if (!x?.missing) return;
    const still: typeof x.missing = [];
    for (const m of x.missing) {
      const t = matchTrack(m, lib.tracks);
      if (t && !x.trackIds.includes(t.id)) x.trackIds.push(t.id);
      else if (!t) still.push(m);
    }
    x.missing = still;
    left = still.length;
  });
  return left;
}

const ymSearch = (m: { title: string; artist: string }) =>
  `https://music.yandex.ru/search?text=${encodeURIComponent(`${m.artist} ${m.title}`.trim())}`;

/**
 * Треки плейлиста, которых нет в библиотеке. Лира не скачивает музыку сама — пользователь
 * добавляет свои файлы, а они сразу встают в плейлист.
 */
const NONE: NonNullable<Playlist["missing"]> = []; // один и тот же пустой список: новый на каждый вызов зациклил бы перерисовку

export function MissingTracks({ playlistId, compact }: { playlistId: string; compact?: boolean }) {
  const missing = useLibrary((l) => l.data.playlists.find((p) => p.id === playlistId)?.missing ?? NONE);
  const importing = useLibrary((l) => l.importing);
  const [result, setResult] = useState<{ added: number; left: number } | null>(null);

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const before = missing.length;
    const picked = fromFileList(list);
    if (!(await importFrom((onError) => expandZips(picked, onError)))) return;
    const left = recheckMissing(playlistId);
    setResult({ added: before - left, left });
  };

  if (!missing.length && !result) return null;

  return (
    <div>
      <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: compact ? 260 : undefined, overflowY: "auto", margin: "8px 0 12px" }}>
        {missing.map((m, i) => (
          <div key={i} className="row" style={{ gap: 8, fontSize: 14, minHeight: 30 }}>
            <span className="ellipsis" style={{ flex: 1 }}>
              <span className="muted">{m.artist ? `${m.artist} — ` : ""}</span>
              {m.title}
            </span>
            <a className="icon-btn" href={ymSearch(m)} target="_blank" rel="noreferrer" title="Открыть в Яндекс Музыке" style={{ width: 28, height: 28 }}>
              <Icon name="search" size={14} />
            </a>
          </div>
        ))}
      </div>

      {result && (
        <div className={result.left ? "muted" : ""} style={{ fontSize: 13, marginBottom: 10, lineHeight: 1.5 }}>
          {result.added > 0 ? `Встало в плейлист: ${result.added}. ` : ""}
          {result.left
            ? `Не удалось найти ${result.left} — скачайте эти треки сами и добавьте их в библиотеку (кнопкой ниже или перетаскиванием).`
            : "Все треки на месте!"}
        </div>
      )}

      {missing.length > 0 && (
        <div className="row" style={{ flexWrap: "wrap" }}>
          <label className={`btn ${compact ? "primary" : "small"}`} aria-disabled={!!importing}>
            <Icon name="upload" size={16} /> {importing ? `Добавляю ${importing.done}/${importing.total}…` : "Добавить скачанные файлы"}
            <input
              type="file"
              multiple
              hidden
              disabled={!!importing}
              accept="audio/*,video/mp4,.lrc,.zip,image/*"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {!compact && (
            <button
              className="btn small ghost"
              onClick={() => {
                const before = missing.length;
                const left = recheckMissing(playlistId);
                setResult({ added: before - left, left });
              }}
            >
              Проверить снова
            </button>
          )}
        </div>
      )}
    </div>
  );
}
