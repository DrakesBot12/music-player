"use client";
import { leftText, type Run } from "@/lib/transfer/messages";
import s from "./transfer.module.css";

/** Сколько передано и сколько осталось — одинаково на обоих устройствах */
export function Progress({ run, note }: { run: Run; note?: string }) {
  const lost = run.phase === "lost";
  return (
    <div className={s.run} role="status">
      <b>
        {run.done} из {run.total}
      </b>
      <div className={s.bar} role="progressbar" aria-label="Передано" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(run.share * 100)}>
        <i style={{ transform: `scaleX(${run.share})` }} />
      </div>
      <p>{lost ? "Связь пропала. Продолжу сама, как только устройства снова увидят друг друга." : run.left != null ? `Осталось ${leftText(run.left)}` : "Считаю, сколько осталось…"}</p>
      {note && <p>{note}</p>}
    </div>
  );
}
