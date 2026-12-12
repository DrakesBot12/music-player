"use client";
import { useEffect, useState } from "react";
import { eraseStats, readStats, statsCsv, statsHere } from "@/lib/stats";
import { nextYearShow } from "@/lib/year";
import { toast } from "@/store/ui";
import { Section } from "../panels/controls";
import { Icon } from "../ui/Icon";

const firstEvent = () =>
  readStats().then(
    (e) => e.find((x) => x.e !== "last")?.at ?? null,
    () => null,
  );

/** Настройки → «Статистика»: что копится, скачать и стереть. На телефоне её нет — там не считаем. */
export function StatsSection() {
  const [since, setSince] = useState<number | null>(null);
  const [year] = useState(nextYearShow);
  useEffect(() => void firstEvent().then(setSince), []);
  if (!statsHere()) return null;

  const save = async () => {
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await statsCsv());
      a.download = "Лира — статистика.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      toast(`Не получилось: ${(e as Error).message}`);
    }
  };
  const erase = async () => {
    if (!confirm("Стереть всю статистику? Итоги года начнут считаться заново, а вернуть стёртое будет нельзя.")) return;
    try {
      await eraseStats();
      toast("Статистика стёрта");
    } catch (e) {
      toast(`Стёрлось не всё: ${(e as Error).message}`);
    }
    setSince(await firstEvent());
  };

  return (
    <>
      <Section>Статистика</Section>
      <p className="muted" style={{ lineHeight: 1.6, marginTop: 0 }}>
        Лира запоминает, что, когда и сколько вы слушали, и в декабре {year} покажет итоги года. Всё хранится только на этом компьютере
        {since ? ` и копится с ${new Date(since).toLocaleDateString("ru", { day: "numeric", month: "long", year: "numeric" }).replace(/\s?г\.$/, "")}` : ""}.
      </p>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn" onClick={save}>
          <Icon name="download" size={16} /> Скачать статистику
        </button>
        <button className="btn ghost" onClick={erase}>
          <Icon name="trash" size={16} /> Стереть
        </button>
      </div>
    </>
  );
}
