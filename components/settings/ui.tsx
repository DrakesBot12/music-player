"use client";
import { useState } from "react";
import { inApp } from "@/lib/native";
import { FieldLabel } from "../panels/controls";
import s from "./settings.module.css";

/** В приложении и так понятно, что настройки телефона — только для телефона */
export const HERE = inApp ? undefined : "Только на этом устройстве";

/** Раздел настроек: крупный заголовок и карточка со строками. where — на что действует */
export function Group({ id, title, where, children }: { id: string; title: string; where?: string; children: React.ReactNode }) {
  return (
    <section id={id} className={s.group} aria-labelledby={`${id}-title`}>
      <div className={s.head}>
        <h2 id={`${id}-title`}>{title}</h2>
        {where && <span>{where}</span>}
      </div>
      <div className={s.card}>{children}</div>
    </section>
  );
}

/** Подпись, которая при смене перетекает: старая гаснет поверх новой */
function Text({ children }: { children: string }) {
  const [now, setNow] = useState(children);
  const [old, setOld] = useState<string | null>(null);
  if (now !== children) {
    setOld(now);
    setNow(children);
  }
  return (
    <span className={s.text}>
      <span key={now} className={old != null ? s.in : undefined}>
        {now}
      </span>
      {old != null && (
        <span key={`${old}→${now}`} className={s.out} aria-hidden onAnimationEnd={() => setOld(null)}>
          {old}
        </span>
      )}
    </span>
  );
}

/** Раскрывается и складывается по высоте; сложенное не видно ни глазам, ни клавиатуре */
function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className={s.fold} data-open={open || undefined} inert={!open}>
      <div>{children}</div>
    </div>
  );
}

/** Одна настройка: слева название и пояснение, справа — чем менять. wide — ползунку и длинному полю нужно место */
export function Row({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: React.ReactNode }) {
  // пояснение пропало — пусть складывается с прежним текстом, а не пустым
  const [last, setLast] = useState(hint);
  if (hint && hint !== last) setLast(hint);
  return (
    <div className={s.row} data-wide={wide || undefined} role="group" aria-label={label}>
      <div className={s.name}>
        <b>
          <Text>{label}</Text>
        </b>
        {last && (
          <Fold open={!!hint}>
            <p>
              <Text>{last}</Text>
            </p>
          </Fold>
        )}
      </div>
      <div className={s.control}>
        <FieldLabel.Provider value={label}>{children}</FieldLabel.Provider>
      </div>
    </div>
  );
}

/** Уточнения к настройке над ними: с отступом и линией, раскрыты только когда они к чему-то относятся */
export function Sub({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <Fold open={open}>
      <div className={s.sub}>{children}</div>
    </Fold>
  );
}

/** Текст и кнопки без пары «название — значение» */
export function Block({ children }: { children: React.ReactNode }) {
  return <div className={s.block}>{children}</div>;
}

/** Оглавление справа от настроек (на широком экране) */
export function Contents({ items }: { items: [string, string][] }) {
  return (
    <nav className={s.contents} aria-label="Разделы настроек">
      {items.map(([id, label]) => (
        <button key={id} onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
          {label}
        </button>
      ))}
    </nav>
  );
}
