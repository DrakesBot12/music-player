"use client";
import { useEffect, useState } from "react";
import { inApp } from "@/lib/native";
import { nTracks } from "@/lib/plural";
import type { Quality } from "@/lib/transfer/offer";
import { bringBack, dropGone, haltMove, missingFrom, moving, push, resumeMove, setChoice, stopMove, take, useDevices } from "@/store/devices";
import { useLibrary } from "@/store/library";
import { Seg } from "../panels/controls";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { Progress } from "./Progress";
import s from "./devices.module.css";

const HINT: Record<Quality, string> = {
  original: "Файлы как есть. Занимают больше всего места.",
  high: "На слух почти не отличить от оригинала, а места нужно втрое меньше.",
  low: "Меньше всего места, в хороших наушниках разница слышна.",
};

const close = () => {
  const m = useDevices.getState().move;
  if (m && !moving(m)) stopMove(true);
  useDevices.setState({ open: false, choose: null });
};

/** Окно переноса: что переносить, ход, итог. Закрыть можно — перенос продолжится. */
export function MoveModal() {
  const choose = useDevices((d) => d.choose);
  return choose ? <Choose id={choose} /> : <Going />;
}

function Choose({ id }: { id: string }) {
  const near = useDevices((d) => d.near[id]);
  const choice = useDevices((d) => d.choice);
  const tracks = useLibrary((l) => l.byId);
  const data = useLibrary((l) => l.data);
  const dropped = useDevices((d) => d.dropped);
  const playlists = data.playlists.filter((p) => p.trackIds.length);
  const here = !!near?.ids;
  const count = missingFrom(near, choice, tracks, data, dropped);
  const away = dropped.filter((x) => !tracks[x] && near?.ids?.includes(x));
  const nothing = choice.what === "playlists" && !choice.ids.length;
  return (
    <Modal sheet title="Что переносить" onClose={close}>
      <div className={s.form}>
        <div className={s.field} role="group" aria-label="Что переносить">
          <Seg
            value={choice.what}
            onChange={(what) => setChoice({ ...choice, what })}
            options={[
              ["all", "Всё"],
              ["liked", "Мне нравится"],
              ["playlists", "Плейлисты"],
            ]}
          />
          {choice.what === "playlists" && (
            <div className={s.lists}>
              {playlists.map((p) => {
                const on = choice.ids.includes(p.id);
                return (
                  <button
                    key={p.id}
                    className={s.chip}
                    aria-pressed={on}
                    onClick={() => setChoice({ ...choice, ids: on ? choice.ids.filter((x) => x !== p.id) : [...choice.ids, p.id] })}
                  >
                    <span>{p.name}</span> {p.trackIds.length}
                  </button>
                );
              })}
              {!playlists.length && <small>Плейлистов пока нет.</small>}
            </div>
          )}
        </div>
        <div className={s.field} role="group" aria-label="Качество">
          <b>Качество</b>
          <Seg
            value={choice.quality}
            onChange={(quality) => setChoice({ ...choice, quality })}
            options={[
              ["original", "Оригинал"],
              ["high", "Высокое"],
              ["low", "Экономное"],
            ]}
          />
          <small>{HINT[choice.quality]}</small>
        </div>
        {away.length > 0 && (
          <div className={s.field}>
            <small>Удалены с этого устройства и сами сюда не переносятся: {away.length}.</small>
            <div>
              <button className="btn small" onClick={() => bringBack(away)}>
                Забрать и их
              </button>
            </div>
          </div>
        )}
        <div className={s.end}>
          <button className="btn primary" disabled={!near || nothing} onClick={() => (here ? void take(id) : push(id))}>
            {nothing ? "Выберите плейлисты" : here ? (count ? `Забрать · ${nTracks(count)}` : "Проверить обновления") : "Перенести"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Going() {
  const move = useDevices((d) => d.move);
  const on = moving(move);
  const phase = move?.run.phase;
  const seeking = phase === "wait" || phase === "offline" || phase === "lost";
  // долго ищем друг друга — подсказываем, что проверить
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!seeking) return;
    const t = setTimeout(() => setSlow(true), 20_000);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [seeking]);
  useEffect(() => {
    if (!on) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [on]);
  if (!move) return null;

  const { run, way, with: other } = move;
  const taking = way === "take";
  let body: React.ReactNode;
  if (run.phase === "failed")
    body = (
      <>
        <p>{move.error ?? "Перенос остановился."}</p>
        <div className={s.end}>
          <button className="btn primary" onClick={resumeMove}>
            Попробовать снова
          </button>
        </div>
      </>
    );
  else if (run.phase === "done")
    body = (
      <>
        <p className={s.big}>
          <Icon name="check" size={18} /> {run.total ? `Дошло: ${nTracks(run.total)}` : "Новых песен нет, всё уже перенесено"}
        </p>
        {move.missed > 0 && <p>Не дошло файлов: {move.missed}. Перенесите ещё раз, поедут только они.</p>}
        {move.gone.length > 0 && (
          <div className={s.warn}>
            Эти песни раньше пришли с устройства «{other.name}», но там их больше нет: {move.gone.slice(0, 3).join(", ")}
            {move.gone.length > 3 && ` и ещё ${move.gone.length - 3}`}. Здесь они остались, можно ничего не делать.
            <div className={s.end} style={{ marginTop: 12 }}>
              <button className="btn small danger" onClick={() => confirm(`Удалить с этого устройства ${nTracks(move.gone.length)}?`) && void dropGone()}>
                Удалить их отсюда
              </button>
            </div>
          </div>
        )}
        <div className={s.end}>
          <button className="btn primary" onClick={close}>
            Хорошо
          </button>
        </div>
      </>
    );
  else if (run.phase === "stopped")
    body = (
      <>
        <p>
          Остановлено: дошло {run.done} из {run.total}. Их уже можно слушать, а остальное перенести потом.
        </p>
        <div className={s.end}>
          <button className="btn" onClick={close}>
            Закрыть
          </button>
          <button className="btn primary" onClick={resumeMove}>
            <Icon name="play" size={16} /> Продолжить
          </button>
        </div>
      </>
    );
  else if (run.phase === "ask")
    body = taking ? (
      <p>Подтвердите на компьютере: Chrome спрашивает разрешение на устройства в домашней сети.</p>
    ) : (
      <p>
        Нажмите «Разрешить» вверху окна: Chrome спрашивает про устройства в домашней сети. Так музыка пойдёт прямо по Wi-Fi. Это один раз.
      </p>
    );
  else if (run.phase === "run" || (run.phase === "lost" && run.total > 0))
    body = (
      <>
        <Progress
          run={run}
          note={
            !taking
              ? "Не закрывайте Лиру здесь и на втором устройстве."
              : inApp
                ? "Экран можно погасить, Лиру не закрывайте. Слушать музыку можно."
                : "Не гасите экран и не закрывайте Лиру."
          }
          onHalt={haltMove}
        />
        {run.phase === "lost" && slow && <Vpn />}
      </>
    );
  else
    body = (
      <>
        <p>
          {run.phase === "offline" ? "Нет интернета: он нужен, чтобы устройства нашли друг друга." : run.phase === "ready" ? "Связь есть, сверяю, чего не хватает…" : "Соединяюсь…"}
        </p>
        {slow && <Vpn />}
        <div className={s.end}>
          <button
            className="btn"
            onClick={() => {
              stopMove(true);
              close();
            }}
          >
            Отменить
          </button>
        </div>
      </>
    );
  return (
    <Modal sheet title={taking ? `Музыка с «${other.name}»` : `Музыка на «${other.name}»`} onClose={close}>
      <div className={s.form}>{body}</div>
    </Modal>
  );
}

const Vpn = () => (
  <p className={s.warn}>Не соединяется? Проверьте, что оба устройства в одном Wi-Fi и Лира открыта на обоих. Если не помогло, выключите VPN на обоих.</p>
);
