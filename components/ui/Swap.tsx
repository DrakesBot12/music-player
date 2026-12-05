"use client";
import { createContext, useContext, useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import s from "./ui.module.css";

/** true внутри уходящего содержимого — анимации и циклы там можно остановить. */
const Leaving = createContext(false);
export const useLeaving = () => useContext(Leaving);

type Variant = "slide" | "fade" | "rise";

/**
 * Плавная смена содержимого по ключу: старое уезжает/гаснет, новое въезжает.
 * dir: 1 — вперёд (следующий трек), -1 — назад.
 */
export function Swap({
  id,
  dir = 1,
  variant,
  ms = 450,
  fill = false,
  className,
  children,
}: {
  id: string;
  dir?: number;
  variant: Variant;
  ms?: number;
  fill?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [cur, setCur] = useState<{ id: string; node: ReactNode }>({ id, node: children });
  const [out, setOut] = useState<{ id: string; node: ReactNode; dir: number }[]>([]);
  const [moved, setMoved] = useState(false);

  // Ключ сменился — запоминаем уходящее содержимое (паттерн «состояние из пропсов»).
  if (id !== cur.id) {
    setOut((o) => [...o.filter((x) => x.id !== cur.id && x.id !== id).slice(-1), { id: cur.id, node: cur.node, dir }]);
    setCur({ id, node: children });
    setMoved(true);
  }

  useEffect(() => {
    if (!out.length) return;
    const t = setTimeout(() => setOut([]), ms);
    return () => clearTimeout(t);
  }, [out, ms]);

  const v = { "--dir": dir, "--ms": `${ms}ms` } as CSSProperties;
  return (
    <div className={`${s.swap} ${fill ? s.swapFill : ""} ${s["swap_" + variant]} ${className ?? ""}`} style={v}>
      {/* один массив с ключами: уходящий элемент не пересоздаётся, а просто меняет класс */}
      {[
        ...out.map((o) =>
          o.node ? (
            <div key={o.id} className={s.swapOut} style={{ "--dir": o.dir } as CSSProperties} aria-hidden>
              <Leaving.Provider value={true}>{o.node}</Leaving.Provider>
            </div>
          ) : null,
        ),
        <div key={id} className={moved ? s.swapIn : s.swapStill}>
          <Leaving.Provider value={false}>{children}</Leaving.Provider>
        </div>,
      ]}
    </div>
  );
}
