"use client";
import { createPortal } from "react-dom";
import { useEffect, useRef } from "react";
import { Icon } from "./Icon";
import { useFocusTrap } from "./focusTrap";
import { useBackLayer } from "./backLayers";
import { useSheetDrag } from "./useSheetDrag";
import s from "./ui.module.css";

export function Modal({
  title,
  onClose,
  children,
  wide = false,
  sheet = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  /** На телефоне выезжает снизу, закрывается, если потянуть за верх */
  sheet?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  useBackLayer(onClose);
  const { handle } = useSheetDrag(box, onClose);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [onClose]);

  return createPortal(
    <div className={`${s.backdrop} ${sheet ? s.fromBelow : ""}`} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`${s.modal} ${wide ? s.wide : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        {sheet && (
          <div className={s.modalGrab} {...handle}>
            <i className={s.sheetGrab} />
          </div>
        )}
        <div className={s.modalHead}>
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <Icon name="close" />
          </button>
        </div>
        <div className={s.modalBody}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
