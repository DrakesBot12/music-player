"use client";
import { createPortal } from "react-dom";
import { useEffect, useRef } from "react";
import { Icon } from "./Icon";
import { useFocusTrap } from "./focusTrap";
import s from "./ui.module.css";

export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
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
    <div className={s.backdrop} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`${s.modal} ${wide ? s.wide : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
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
