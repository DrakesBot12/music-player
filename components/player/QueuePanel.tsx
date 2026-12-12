"use client";
import { ArtistLinks } from "../track/ArtistLinks";
import { useState } from "react";
import { usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";
import { useUI } from "@/store/ui";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { EmptyState } from "../ui/EmptyState";
import Link from "next/link";
import { formatDur } from "../hooks";
import s from "./player.module.css";

export function QueuePanel() {
  const open = useUI((u) => u.queueOpen);
  const queue = usePlayer((p) => p.queue);
  const index = usePlayer((p) => p.index);
  const byId = useLibrary((l) => l.byId);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const P = usePlayer.getState();
  // Ключ — трек и который он раз по счёту, а не место: при перестановке строка та же, фокус не теряется.
  const seen = new Map<string, number>();
  const keyOf = (id: string) => {
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return `${id}#${n}`;
  };

  return (
    <aside className={`${s.queue} ${open ? s.queueOpen : ""}`} aria-label="Очередь" aria-hidden={!open} inert={!open}>
      <div className={s.queueHead}>
        <h3>Очередь</h3>
        <button className="icon-btn" onClick={() => useUI.getState().setQueueOpen(false)} aria-label="Закрыть очередь" title="Закрыть">
          <Icon name="close" />
        </button>
      </div>
      <div className={s.queueList}>
        {queue.length === 0 && (
          <div style={{ padding: "0 12px" }}>
            <EmptyState icon="queue" title="Очередь пуста" text="Включите трек — следующие за ним появятся здесь.">
              <Link className="btn primary" href="/library/" onClick={() => useUI.getState().setQueueOpen(false)}>
                <Icon name="music" size={16} /> Открыть треки
              </Link>
            </EmptyState>
          </div>
        )}
        {queue.map((id, i) => {
          const t = byId[id];
          if (!t) return null;
          return (
            <div
              key={keyOf(id)}
              className={`${s.qItem} ${i === index ? s.qCurrent : ""} ${i < index ? s.qPast : ""}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                setDragFrom(i);
              }}
              onDragOver={(e) => dragFrom != null && e.preventDefault()}
              onDragEnd={() => setDragFrom(null)}
              onDrop={(e) => {
                if (dragFrom == null) return; // тащат файлы — их примет импорт
                e.preventDefault();
                e.stopPropagation();
                if (dragFrom !== i) P.moveInQueue(dragFrom, i);
                setDragFrom(null);
              }}
            >
              <Cover track={t} size={40} radius={6} />
              <div className="grow" onClick={(e) => e.detail < 2 && void P.jump(i)} style={{ cursor: "pointer" }}>
                {/* нажатие всплывает до блока; Alt+↑/↓ — переставить с клавиатуры */}
                <button
                  className={`ellipsis ${s.qTitle}`}
                  aria-current={i === index ? "true" : undefined}
                  onKeyDown={(e) => {
                    const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
                    if (!e.altKey || to < 0 || to >= queue.length) return;
                    e.preventDefault();
                    P.moveInQueue(i, to);
                  }}
                >
                  {t.title}
                </button>
                <ArtistLinks artist={t.artist} className="ellipsis muted" />
              </div>
              <span className={`muted ${s.qDur}`}>{formatDur(t.duration)}</span>
              <span className={s.qMove}>
                <button className="icon-btn" disabled={i === 0} onClick={() => P.moveInQueue(i, i - 1)} title="Выше" aria-label={`Выше: ${t.title}`}>
                  <Icon name="up" size={14} />
                </button>
                <button className="icon-btn" disabled={i === queue.length - 1} onClick={() => P.moveInQueue(i, i + 1)} title="Ниже" aria-label={`Ниже: ${t.title}`}>
                  <Icon name="down" size={14} />
                </button>
              </span>
              {i !== index && (
                <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => P.removeFromQueue(i)} title="Убрать" aria-label={`Убрать из очереди: ${t.title}`}>
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className={s.queueFoot}>Когда очередь кончится — заиграет случайный трек из библиотеки (если повтор выключен).</div>
    </aside>
  );
}
