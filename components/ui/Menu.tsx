"use client";
import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import s from "./ui.module.css";

export interface MenuItem {
  label: string;
  icon?: string;
  onClick?: () => void;
  danger?: boolean;
  submenu?: MenuItem[];
  divider?: boolean;
  disabled?: boolean;
}

export interface MenuAnchor {
  x: number;
  y: number;
  /** Кнопка, от которой открыто меню: тогда меню встаёт рядом с ней, не перекрывая */
  rect?: { left: number; right: number; top: number; bottom: number };
  /** start — левым краем к кнопке, end — правым */
  align?: "start" | "end";
  /** below — под кнопкой, above — над ней (если влезает) */
  place?: "below" | "above";
}

/** Чем закрыли меню в последний раз (нажатие мимо него) — чтобы кнопка, открывшая его, по повторному нажатию только закрывала. */
let closedBy: { target: Node; at: number } | null = null;

/**
 * Меню только что закрылось нажатием на эту кнопку? Тогда её клик не открывает меню заново.
 * Звать в onClick кнопки, открывающей меню.
 */
export function menuJustClosedBy(el: Element): boolean {
  const c = closedBy;
  closedBy = null;
  return !!c && performance.now() - c.at < 1500 && el.contains(c.target);
}

/** Всплывающее меню у курсора/кнопки, само ужимается в экран. */
export function Menu({ anchor, items, onClose }: { anchor: MenuAnchor; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y });
  const [sub, setSub] = useState<number | null>(null);
  // куда раскрывать подменю: вбок, если влезает, иначе внутри меню (узкий экран)
  const [subSide, setSubSide] = useState<"right" | "left" | "inline">("right");

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // размеры без учёта анимации появления (scale) — иначе меню чуть наезжает на кнопку
    const r = { width: el.offsetWidth, height: el.offsetHeight };
    const W = window.innerWidth;
    const H = window.innerHeight;
    const b = anchor.rect;
    const place = (left: number) =>
      setSubSide(W <= 600 ? "inline" : left + r.width * 2 + 16 <= W ? "right" : left - r.width - 4 >= 8 ? "left" : "inline");
    if (b) {
      const gap = 8;
      let left = anchor.align === "end" ? b.right - r.width : b.left;
      left = Math.max(12, Math.min(left, W - r.width - 12));
      const above = b.top - gap - r.height;
      const below = b.bottom + gap;
      const fitsAbove = above >= 8;
      const fitsBelow = below + r.height <= H - 8;
      let top: number;
      if (anchor.place === "above") top = fitsAbove || !fitsBelow ? Math.max(8, above) : below;
      else top = fitsBelow || !fitsAbove ? Math.min(below, Math.max(8, H - 8 - r.height)) : above;
      setPos({ left, top });
      place(left);
      return;
    }
    const left = Math.min(anchor.x, W - r.width - 8);
    const top = anchor.y + r.height > H - 8 ? Math.max(8, anchor.y - r.height) : anchor.y;
    setPos({ left: Math.max(8, left), top });
    place(Math.max(8, left));
  }, [anchor, sub]);

  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        closedBy = { target: e.target as Node, at: performance.now() };
        onClose();
      }
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    setTimeout(() => {
      window.addEventListener("pointerdown", close);
      window.addEventListener("keydown", esc);
      window.addEventListener("resize", onClose);
    });
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  return createPortal(
    <div ref={ref} className={s.menu} style={pos} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        it.divider ? (
          <div key={i} className={s.menuDivider} />
        ) : (
          <div key={i} className={s.menuItemWrap} onMouseEnter={() => setSub(it.submenu ? i : null)}>
            <button
              className={`${s.menuItem} ${it.danger ? s.danger : ""}`}
              disabled={it.disabled}
              onClick={() => {
                if (it.submenu) return setSub(sub === i ? null : i);
                it.onClick?.();
                onClose();
              }}
            >
              {it.icon && <Icon name={it.icon} size={16} />}
              <span className="grow">{it.label}</span>
              {it.submenu && <Icon name="right" size={14} />}
            </button>
            {it.submenu && sub === i && (
              <div className={`${s.menu} ${s.submenu} ${subSide === "left" ? s.submenuLeft : subSide === "inline" ? s.submenuInline : ""}`}>
                {it.submenu.length === 0 && <div className={s.menuEmpty}>Пусто</div>}
                {it.submenu.map((x, j) => (
                  <button
                    key={j}
                    className={s.menuItem}
                    onClick={() => {
                      x.onClick?.();
                      onClose();
                    }}
                  >
                    {x.icon && <Icon name={x.icon} size={16} />}
                    <span className="grow ellipsis">{x.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ),
      )}
    </div>,
    document.body,
  );
}

export function useMenu(opts: { align?: "start" | "end"; place?: "below" | "above" } = {}) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const open = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // повторное нажатие на ту же кнопку закрывает меню, а не открывает снова
    if (e.type !== "contextmenu" && menuJustClosedBy(e.currentTarget as Element)) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setAnchor(
      e.type === "contextmenu"
        ? { x: e.clientX, y: e.clientY }
        : { x: r.left, y: r.bottom + 6, rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, ...opts },
    );
  };
  return { anchor, open, close: () => setAnchor(null) };
}
