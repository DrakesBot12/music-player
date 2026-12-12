"use client";
import { useEffect, useState } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useUI } from "@/store/ui";
import { useWave } from "@/store/wave";
import { isChecked } from "@/lib/wave/learn";
import { TAGS } from "@/lib/wave/tags";
import type { Track } from "@/lib/types";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { TagEditor, saveTags, useTags } from "./TagEditor";
import s from "./wave.module.css";

/** За сколько секунд до конца спрашиваем и сколько ждём ответа */
const BEFORE_END = 25;
const WAIT = 45_000;

/** В конце трека: верно ли расставлены его метки. Один раз на трек, музыке не мешает. */
export function AskCard() {
  const ask = useWave((w) => w.ask);
  const id = usePlayer((p) => p.queue[p.index]);
  const ending = usePlayer((p) => p.playing && p.duration > 60 && p.duration - p.time < BEFORE_END);
  const track = useLibrary((l) => (id ? l.byId[id] : undefined));
  const panel = useUI((u) => u.panel);
  // о ком спрашиваем: карточка остаётся, даже когда уже пошёл следующий трек
  const [about, setAbout] = useState<string | null>(null);
  const [asked] = useState(() => new Set<string>());
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!ask || !ending || !track || isChecked(track) || asked.has(track.id) || document.hidden) return;
    asked.add(track.id);
    setAbout(track.id); // eslint-disable-line react-hooks/set-state-in-effect
  }, [ask, ending, track, asked]);
  useEffect(() => {
    if (!about || editing) return;
    const t = setTimeout(() => setAbout(null), WAIT);
    return () => clearTimeout(t);
  }, [about, editing]);

  const t = useLibrary((l) => (about ? l.byId[about] : undefined));
  if (!t || !ask) return null;
  const close = () => {
    setEditing(false);
    setAbout(null);
  };
  if (editing) return <TagEditor track={t} onClose={close} />;
  if (panel) return null;
  return <Card key={t.id} track={t} onEdit={() => setEditing(true)} onClose={close} />;
}

function Card({ track, onEdit, onClose }: { track: Track; onEdit: () => void; onClose: () => void }) {
  const tags = useTags(track.id);
  return (
    <div className={s.ask} role="region" aria-label="Метки трека">
      <div className={s.askHead}>
        <Cover track={track} size={40} radius={8} />
        <div className={s.names}>
          <b className="ellipsis">{track.title}</b>
          <span className="ellipsis">{tags.length ? "Метки верны?" : "Какой это трек?"}</span>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Не сейчас" title="Не сейчас">
          <Icon name="close" size={18} />
        </button>
      </div>
      {tags.length > 0 && (
        <p className={s.askTags}>
          {tags.map((id) => (
            <span key={id}>{TAGS[id].label}</span>
          ))}
        </p>
      )}
      <div className={s.askBtns}>
        {tags.length > 0 && (
          <button
            className="btn small primary"
            onClick={() => {
              void saveTags(track, tags);
              onClose();
            }}
          >
            <Icon name="check" size={14} /> Верно
          </button>
        )}
        <button className="btn small" onClick={onEdit}>
          <Icon name="edit" size={14} /> {tags.length ? "Поправить" : "Описать"}
        </button>
        <button
          className={`btn small ghost ${s.never}`}
          onClick={() => {
            useWave.getState().setAsk(false);
            useUI.getState().toast("Больше не спрошу. Вернуть вопросы можно в Настройках");
            onClose();
          }}
        >
          Не спрашивать
        </button>
      </div>
    </div>
  );
}
