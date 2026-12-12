"use client";
import { useState } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { isChecked, seedOf, tagsOf } from "@/lib/wave/learn";
import { TAGS, type TagId } from "@/lib/wave/tags";
import type { Track } from "@/lib/types";
import { Cover } from "../ui/Cover";
import { EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icon";
import { saveTags, TagEditor } from "./TagEditor";
import s from "./wave.module.css";

const PACK = 5;

/** Пять непроверенных треков: сначала те, чьи метки угаданы, потом недавно звучавшие. */
function nextPack(tracks: Track[], history: { id: string }[], done: Set<string>): string[] {
  const heard = new Map(history.map((h, i) => [h.id, i]));
  return tracks
    .filter((t) => !isChecked(t) && !done.has(t.id))
    .map((t) => ({ id: t.id, k: (seedOf(t) ? 1000 : 0) + (heard.get(t.id) ?? 900) }))
    .sort((a, b) => a.k - b.k)
    .slice(0, PACK)
    .map((x) => x.id);
}

/** Вкладка «Оценить»: послушать и проверить метки по пять треков. */
export function RateList() {
  const tracks = useLibrary((l) => l.tracks);
  const byId = useLibrary((l) => l.byId);
  const [seen] = useState(() => new Set<string>());
  const [pack, setPack] = useState(() => nextPack(tracks, useLibrary.getState().data.history, seen));
  const [editing, setEditing] = useState<Track | null>(null);
  const checked = tracks.filter(isChecked).length;
  const tags = tagsOf(tracks);
  const list = pack.map((id) => byId[id]).filter(Boolean);

  const more = () => {
    pack.forEach((id) => seen.add(id));
    let next = nextPack(tracks, useLibrary.getState().data.history, seen);
    if (!next.length) {
      seen.clear(); // пропущенные — по второму кругу
      next = nextPack(tracks, useLibrary.getState().data.history, seen);
    }
    setPack(next);
  };

  if (!list.length)
    return <EmptyState icon="check" title="Всё проверено" text={tracks.length ? "Метки всех треков подтверждены. Поправить их можно в меню трека." : "Добавьте музыку, и здесь появятся треки для оценки."} />;
  const allDone = list.every(isChecked);
  return (
    <div className={s.rate}>
      <p className={s.rateLead}>
        По меткам «Моя волна» понимает, что включать под настроение и занятие. Послушайте трек и проверьте, подходят ли они. Проверено {checked} из {tracks.length}.
      </p>
      <ul className={s.rateList}>
        {list.map((t) => (
          <Row key={t.id} track={t} tags={tags.get(t.id)!} ids={list.map((x) => x.id)} onEdit={() => setEditing(t)} />
        ))}
      </ul>
      <button className={`btn ${allDone ? "primary" : ""}`} onClick={more}>
        <Icon name={allDone ? "check" : "next"} size={16} /> {allDone ? "Ещё пять" : "Пропустить и показать другие"}
      </button>
      {editing && <TagEditor track={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Row({ track, tags, ids, onEdit }: { track: Track; tags: TagId[]; ids: string[]; onEdit: () => void }) {
  const playing = usePlayer((p) => p.playing && p.queue[p.index] === track.id);
  const ok = isChecked(track);
  return (
    <li className={s.rateRow} data-ok={ok || undefined}>
      <button className={s.ratePlay} onClick={() => usePlayer.getState().playId(track.id, ids)} aria-label={`${playing ? "Пауза" : "Играть"}: ${track.title}`}>
        <Cover track={track} size={64} radius={10} />
        <Icon name={playing ? "pause" : "play"} size={22} />
      </button>
      <div className={s.rateText}>
        <b className="ellipsis">{track.title}</b>
        <span className="ellipsis">{track.artist}</span>
        <p className={s.askTags}>{tags.length ? tags.map((id) => <span key={id}>{TAGS[id].label}</span>) : "Меток пока нет"}</p>
      </div>
      <div className={s.rateBtns}>
        {ok ? (
          <span className={s.okMark}>
            <Icon name="check" size={16} /> Проверено
          </span>
        ) : (
          tags.length > 0 && (
            <button className="btn small primary" onClick={() => void saveTags(track, tags)}>
              <Icon name="check" size={14} /> Верно
            </button>
          )
        )}
        <button className="btn small" onClick={onEdit}>
          <Icon name="edit" size={14} /> Поправить
        </button>
      </div>
    </li>
  );
}
