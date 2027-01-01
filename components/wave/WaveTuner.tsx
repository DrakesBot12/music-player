"use client";
import { useMemo } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useWave } from "@/store/wave";
import { fitting, isTuned, type Character, type WaveSettings } from "@/lib/wave/pick";
import { idsOf, TAGS, type TagId } from "@/lib/wave/tags";
import { plural } from "@/lib/plural";
import { Modal } from "../ui/Modal";
import { Icon } from "../ui/Icon";
import s from "./wave.module.css";

const CHARACTERS: [Character, string, string, string][] = [
  ["loved", "Любимое", "Лайки и то, что слушаете чаще", "heart"],
  ["fresh", "Незнакомое", "Что вы ещё почти не включали", "sparkle"],
  ["forgotten", "Забытое", "Давно не звучало, а раньше нравилось", "history"],
];

/** Коротко о настройках волны: «Бодрая, тренируюсь» */
export function waveSummary(w: WaveSettings): string {
  const parts = [
    ...[w.mood, w.when, w.genre, w.lang].flatMap((id) => (id ? [TAGS[id].label] : [])),
    ...CHARACTERS.filter(([id]) => id === w.character).map(([, label]) => label),
  ];
  return parts.map((x, i) => (i && !/[A-Z]/.test(x) ? x.toLowerCase() : x)).join(", ");
}

export function WaveTuner() {
  const open = useWave((w) => w.open);
  return open ? <Tuner /> : null;
}

function Tuner() {
  const w = useWave((x) => x.settings);
  const { tune, reset, setOpen } = useWave.getState();
  const tracks = useLibrary((l) => l.tracks);
  const disliked = useLibrary((l) => l.data.disliked);
  const on = usePlayer((p) => p.wave);
  const n = useMemo(() => fitting(tracks.filter((track) => !disliked.includes(track.id)), w).length, [tracks, disliked, w]);
  const close = () => setOpen(false);
  const toggle = (key: "when" | "mood" | "genre" | "lang", id: TagId) => tune({ [key]: w[key] === id ? null : id });

  const chips = (key: "when" | "genre" | "lang") => (
    <div className={s.chips}>
      {idsOf(key).map((id) => (
        <button key={id} className={s.chip} aria-pressed={w[key] === id} onClick={() => toggle(key, id)}>
          {TAGS[id].label}
        </button>
      ))}
    </div>
  );

  return (
    <Modal title="Настроить волну" onClose={close} wide>
      <div className={s.tuner}>
        <section>
          <h4>Под настроение</h4>
          <div className={s.moods}>
            {idsOf("mood").map((id) => (
              <button key={id} className={s.mood} data-mood={id} aria-pressed={w.mood === id} onClick={() => toggle("mood", id)}>
                <i />
                {TAGS[id].label}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h4>Под занятие</h4>
          {chips("when")}
        </section>
        <section>
          <h4>По характеру</h4>
          <div className={s.characters}>
            {CHARACTERS.map(([id, label, about, icon]) => (
              <button key={id} className={s.character} aria-pressed={w.character === id} onClick={() => tune({ character: w.character === id ? null : id })}>
                <Icon name={icon} size={20} />
                <b>{label}</b>
                <span>{about}</span>
              </button>
            ))}
          </div>
        </section>
        <section>
          <h4>По языку</h4>
          {chips("lang")}
        </section>
        <section>
          <h4>По жанру</h4>
          {chips("genre")}
        </section>
      </div>
      <div className={s.tunerFoot}>
        <span className={s.count} aria-live="polite">
          {n >= 5 || !isTuned(w)
            ? `${plural(n, "Подходит", "Подходят", "Подходят")} ${n} ${plural(n, "трек", "трека", "треков")}`
            : n
              ? `Точно ${plural(n, "подходит", "подходят", "подходят")} ${n}, дальше сыграет похожее`
              : "Точно подходящих нет, сыграет самое близкое"}
        </span>
        <button className="btn ghost" onClick={reset} disabled={!isTuned(w)}>
          <Icon name="undo" size={16} /> Сбросить
        </button>
        <button
          className="btn primary"
          disabled={!tracks.length}
          onClick={() => {
            void usePlayer.getState().startWave();
            close();
          }}
        >
          <Icon name="play" size={16} /> {on ? "Начать заново" : "Включить волну"}
        </button>
      </div>
    </Modal>
  );
}
