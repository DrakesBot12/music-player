"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { queryOf, scoreOf } from "@/lib/find";
import { useUI } from "@/store/ui";
import { Cover } from "../../ui/Cover";
import { useFocusTrap } from "../../ui/focusTrap";
import { useBackLayer } from "../../ui/backLayers";
import { Icon } from "../../ui/Icon";
import s from "./palette.module.css";
import { type Item, close, useItems } from "./paletteItems";

/** Быстрая команда: Ctrl+K в любом месте. */
export function Palette() {
  const open = useUI((u) => u.palette);
  return open ? <PaletteBox /> : null;
}

function PaletteBox() {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  useBackLayer(close);
  const { base, actions } = useItems();

  const found = useMemo(() => {
    const query = queryOf(q);
    if (!query.length) return actions.slice(0, 8);
    return [...base, ...actions]
      .map((it, i) => ({ it, i, n: scoreOf(query, it.title, `${it.sub ?? ""} ${it.also ?? ""}`) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .slice(0, 40)
      .map((x) => x.it);
  }, [q, base, actions]);
  const cur = Math.min(at, found.length - 1);

  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [cur, found]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    close();
    it.run();
  };
  const onKey = (e: React.KeyboardEvent) => {
    const n = found.length;
    if (e.key === "Escape") close();
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) run(found[cur]);
    else if (e.key === "ArrowDown" && n) setAt((cur + 1) % n);
    else if (e.key === "ArrowUp" && n) setAt((cur - 1 + n) % n);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return createPortal(
    <div className={s.back} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} className={s.box} role="dialog" aria-modal="true" aria-label="Быстрая команда" onKeyDown={onKey}>
        <div className={s.field}>
          <Icon name="search" size={20} />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            placeholder="Трек, исполнитель, страница или действие"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={found.length ? `palette-${cur}` : undefined}
            aria-label="Что найти или сделать"
            spellCheck={false}
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </div>
        <div ref={list} className={s.list} id="palette-list" role="listbox" aria-label="Найденное">
          {found.map((it, i) => (
            <div
              key={it.key}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === cur}
              className={s.item}
              onPointerMove={() => i !== cur && setAt(i)}
              onClick={() => run(it)}
            >
              {it.track ? (
                <Cover track={it.track} size={40} radius={it.round ? 999 : 8} />
              ) : it.cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.cover} alt="" className={s.pic} />
              ) : (
                <span className={s.pic}>
                  <Icon name={it.icon ?? "music"} size={18} />
                </span>
              )}
              <span className={s.text}>
                <b className="ellipsis">{it.title}</b>
                {it.sub && <span className="ellipsis">{it.sub}</span>}
              </span>
              <small>{it.kind}</small>
            </div>
          ))}
          {!found.length && <p className={s.none}>Ничего не нашлось. Попробуйте название трека или «настройки»</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
