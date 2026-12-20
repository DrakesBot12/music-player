"use client";
import { leftText, sizeText, type Run } from "@/lib/transfer/messages";
import { Icon } from "../ui/Icon";
import s from "./devices.module.css";

/** Что едет, сколько передано и сколько осталось — одинаково на обоих устройствах */
export function Progress({ run, note, onHalt }: { run: Run; note: string; onHalt: () => void }) {
  const lost = run.phase === "lost";
  return (
    <div className={s.run}>
      <b>
        {Math.min(run.done + (run.now ? 1 : 0), run.total)} из {run.total}
      </b>
      <p className={s.now}>{lost ? "Связь пропала" : (run.now ?? "Готовлю первый трек…")}</p>
      <div className={s.bar} role="progressbar" aria-label="Передано" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(run.share * 100)}>
        <i style={{ transform: `scaleX(${run.share})` }} />
      </div>
      <p className={s.facts}>
        {lost ? (
          "Продолжу сама, как только устройства снова увидят друг друга."
        ) : (
          <>
            <span>
              {sizeText(run.got)} из {sizeText(run.size)}
            </span>
            {run.speed > 0 && <span>{(run.speed / 1e6).toLocaleString("ru", { maximumFractionDigits: 1 })} МБ/с</span>}
            {run.left != null && <span>осталось {leftText(run.left)}</span>}
          </>
        )}
      </p>
      <p className={s.note}>{note}</p>
      <button className="btn" onClick={onHalt}>
        <Icon name={lost ? "close" : "pause"} size={16} /> {lost ? "Отменить" : "Остановить"}
      </button>
    </div>
  );
}
