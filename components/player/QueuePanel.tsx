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

  return (
    <aside className={`${s.queue} ${open ? s.queueOpen : ""}`} aria-hidden={!open}>
      <div className={s.queueHead}>
        <h3>Очередь</h3>
        <button className="icon-btn" onClick={() => useUI.getState().setQueueOpen(false)}>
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
              key={`${id}-${i}`}
              className={`${s.qItem} ${i === index ? s.qCurrent : ""} ${i < index ? s.qPast : ""}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                setDragFrom(i);
              }}
              onDragOver={(e) => dragFrom != null && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (dragFrom != null && dragFrom !== i) P.moveInQueue(dragFrom, i);
                setDragFrom(null);
              }}
              onDoubleClick={() => P.jump(i)}
            >
              <Cover track={t} size={40} radius={6} />
              <div className="grow" onClick={() => P.jump(i)} style={{ cursor: "pointer" }}>
                <div className="ellipsis" style={{ fontWeight: 700 }}>{t.title}</div>
                <ArtistLinks artist={t.artist} className="ellipsis muted" />
              </div>
              <span className="muted" style={{ fontSize: 12 }}>{formatDur(t.duration)}</span>
              {i !== index && (
                <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => P.removeFromQueue(i)} title="Убрать">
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
