"use client";
import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Видимые элементы, на которые можно перейти Tab'ом. */
export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
}

/** Открытые окна: Tab держит только верхнее. */
const stack: HTMLElement[] = [];

/**
 * Окно держит фокус у себя (аудит D-05): при открытии фокус переходит внутрь,
 * Tab ходит по кругу внутри окна, после закрытия фокус возвращается туда,
 * откуда окно открыли.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const prev = document.activeElement as HTMLElement | null;
    stack.push(el);
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || stack[stack.length - 1] !== el) return;
      const a = document.activeElement as HTMLElement | null;
      // фокус в меню, открытом из окна (оно в портале) — пусть меню разбирается само
      if (a?.closest("[role=menu]")) return;
      const list = focusables(el);
      if (!list.length) {
        e.preventDefault();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      if (!a || !el.contains(a) || a === el) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && a === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && a === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const i = stack.indexOf(el);
      if (i >= 0) stack.splice(i, 1);
      const now = document.activeElement;
      if (prev?.isConnected && (!now || now === document.body || el.contains(now))) prev.focus({ preventScroll: true });
    };
  }, [ref]);
}
