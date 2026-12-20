"use client";
import { plural } from "@/lib/plural";
import { finishDrops } from "@/store/devices";
import { useLibrary } from "@/store/library";
import { useSync } from "@/store/sync";
import { Modal } from "../ui/Modal";
import s from "./devices.module.css";

/** Песню удалили везде с другого устройства. Здесь файлы сами не стираются — спрашиваем. */
export function DropsPrompt() {
  const drops = useSync((x) => x.drops);
  const ready = useLibrary((l) => l.status === "ready" && !l.importing);
  if (!drops.length || !ready) return null;
  const n = drops.length;
  const from = [...new Set(drops.map((d) => d.by))].map((x) => `«${x}»`).join(", ");
  return (
    <Modal sheet title={n === 1 ? "Удалить песню и отсюда?" : `Удалить и отсюда? ${n} ${plural(n, "песня", "песни", "песен")}`} onClose={() => void finishDrops(false)}>
      <div className={s.form}>
        <p>На устройстве {from} удалили везде. Лайка и мест в плейлистах больше нет, а файлы на этом устройстве остались:</p>
        <ul className={s.names}>
          {drops.map((d) => (
            <li key={d.id}>{d.title}</li>
          ))}
        </ul>
        <div className={s.end}>
          <button className="btn" onClick={() => void finishDrops(false)}>
            Оставить здесь
          </button>
          <button className="btn danger" onClick={() => void finishDrops(true)}>
            Удалить
          </button>
        </div>
      </div>
    </Modal>
  );
}
