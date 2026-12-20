"use client";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { usePlayer } from "@/store/player";
import { useSleep } from "@/store/sleep";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { fmt } from "./seek";
import s from "./sleep.module.css";

const R = 104;
const ROUND = 2 * Math.PI * R;
const MARKS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const clamp = (m: number) => Math.max(1, Math.min(60, m));

/** Таймер сна: круг на час, как в ЯМ */
export function SleepTimer() {
  const open = useSleep((x) => x.open);
  return open ? <Timer /> : null;
}

function Timer() {
  const { until, atEnd, left } = useSleep();
  const { start, startAtEnd, add, stop, setOpen } = useSleep.getState();
  const hasTrack = usePlayer((p) => p.index >= 0);
  const [minutes, setMinutes] = useState(30);
  const [end, setEnd] = useState(atEnd);
  const on = until != null || atEnd;
  const dial = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const close = () => setOpen(false);

  const shown = until != null ? Math.min(60, left / 60) : minutes;
  const angle = shown * 6;
  const idle = end && until == null;
  const still = on || end;

  const turn = (e: PointerEvent) => {
    const b = dial.current?.getBoundingClientRect();
    if (!b) return;
    const a = (Math.atan2(e.clientX - b.left - b.width / 2, b.top + b.height / 2 - e.clientY) * 180) / Math.PI;
    const m = Math.round(((a + 360) % 360) / 6);
    // через ноль не перескакиваем: час не превращается в минуту и обратно
    setMinutes((was) => (was > 45 && m < 15 ? 60 : was < 15 && m > 45 ? 1 : clamp(m)));
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (!step || still) return;
    e.preventDefault();
    e.stopPropagation();
    setMinutes((m) => clamp(m + step));
  };

  return (
    <Modal title="Таймер сна" onClose={close} sheet>
      <div className={s.timer}>
        <label className={s.row}>
          <span>До конца трека</span>
          <button
            type="button"
            className={`switch ${end ? "on" : ""}`}
            aria-label="До конца трека"
            aria-pressed={end}
            disabled={until != null || (!hasTrack && !end)}
            onClick={() => {
              if (atEnd) stop();
              setEnd(!end);
            }}
          />
        </label>
        <div
          ref={dial}
          className={s.dial}
          data-idle={idle || undefined}
          data-still={still || undefined}
          role="slider"
          tabIndex={still ? -1 : 0}
          aria-label="Через сколько минут остановить"
          aria-valuemin={1}
          aria-valuemax={60}
          aria-valuenow={Math.ceil(shown)}
          aria-disabled={still}
          onKeyDown={key}
          onPointerDown={(e) => {
            if (still) return;
            held.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            turn(e);
          }}
          onPointerMove={(e) => held.current && turn(e)}
          onPointerUp={() => (held.current = false)}
          onPointerCancel={() => (held.current = false)}
        >
          <svg viewBox="0 0 280 280" aria-hidden>
            <circle className={s.track} cx="140" cy="140" r={R} />
            <circle className={s.arc} cx="140" cy="140" r={R} transform="rotate(-90 140 140)" strokeDasharray={`${(ROUND * angle) / 360} ${ROUND}`} />
            <circle className={s.knob} cx="140" cy={140 - R} r="11" transform={`rotate(${angle} 140 140)`} />
            {MARKS.map((m) => (
              <text key={m} x={140 + 128 * Math.sin((m * Math.PI) / 30)} y={140 - 128 * Math.cos((m * Math.PI) / 30)}>
                {m}
              </text>
            ))}
          </svg>
          <b>{until != null ? fmt(left) : `${minutes}:00`}</b>
        </div>
        {on ? (
          <div className={s.foot}>
            {until != null && (
              <button className="btn" onClick={() => add(5)}>
                <Icon name="plus" size={16} /> 5 минут
              </button>
            )}
            <button
              className="btn primary"
              onClick={() => {
                stop();
                setEnd(false);
              }}
            >
              Выключить
            </button>
          </div>
        ) : (
          <div className={s.foot}>
            <button
              className="btn primary"
              onClick={() => {
                if (end) startAtEnd();
                else start(minutes);
                close();
              }}
            >
              Запустить
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
