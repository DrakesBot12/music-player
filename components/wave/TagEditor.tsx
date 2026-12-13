"use client";
import { useState } from "react";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { tagsOf } from "@/lib/wave/learn";
import { GROUPS, idsOf, TAGS, tagsFromText, type TagId } from "@/lib/wave/tags";
import { META_TEXT_MAX } from "@/lib/library/meta";
import { Modal } from "../ui/Modal";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import s from "./wave.module.css";

/** Метки трека, как их сейчас видит волна */
export function useTags(id: string): TagId[] {
  const tracks = useLibrary((l) => l.tracks);
  return tagsOf(tracks).get(id) ?? [];
}

/** Записать проверенные метки. */
export function saveTags(track: Track, t: TagId[], note?: string) {
  const cur = useLibrary.getState().byId[track.id]?.tags;
  return useLibrary.getState().updateTrack(track.id, { tags: { ...cur, t, note: (note ?? cur?.note ?? "").trim() || undefined } });
}

/** Все метки трека: отметить подходящие или описать своими словами. */
export function TagEditor({ track, onClose }: { track: Track; onClose: () => void }) {
  const had = useTags(track.id);
  const [picked, setPicked] = useState<TagId[]>(had);
  const [note, setNote] = useState(track.tags?.note ?? "");

  const toggle = (id: TagId) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  // слова в описании сразу включают свои метки, стёртые слова — выключают
  const write = (v: string) => {
    const was = tagsFromText(note);
    const now = tagsFromText(v);
    setNote(v);
    setPicked((p) => [...p.filter((x) => !was.includes(x) || now.includes(x)), ...now.filter((x) => !was.includes(x) && !p.includes(x))]);
  };

  return (
    <Modal title="Метки трека" onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void saveTags(track, picked, note);
          toast("Метки сохранены", "check");
          onClose();
        }}
      >
        <div className={s.editHead}>
          <Cover track={track} size={56} radius={10} />
          <div className={s.names}>
            <b className="ellipsis">{track.title}</b>
            <span className="ellipsis">{track.artist}</span>
          </div>
        </div>
        <label className={s.note}>
          <span>Опишите своими словами</span>
          <input
            className="input"
            value={note}
            maxLength={META_TEXT_MAX}
            placeholder="Например: энергичный поп для поездки ночью"
            onChange={(e) => write(e.target.value)}
          />
        </label>
        {GROUPS.map(([g, label]) => (
          <section key={g} className={s.group}>
            <h4>{label}</h4>
            <div className={s.chips}>
              {idsOf(g).map((id) => (
                <button type="button" key={id} className={s.chip} aria-pressed={picked.includes(id)} onClick={() => toggle(id)}>
                  {TAGS[id].label}
                </button>
              ))}
            </div>
          </section>
        ))}
        <div className={s.tunerFoot}>
          <span className={s.count} />
          <button type="submit" className="btn primary">
            <Icon name="check" size={16} /> Сохранить
          </button>
        </div>
      </form>
    </Modal>
  );
}
