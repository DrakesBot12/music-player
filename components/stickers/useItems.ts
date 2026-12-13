"use client";
// Наклейки в редакторе: список, «отменить» и «вернуть», чтение и сохранение.
import { useCallback, useEffect, useRef, useState } from "react";
import { NO_STICKERS, type Deck, type Sticker } from "@/lib/stickers";
import { loadStickers, saveStickers, useStickers } from "@/store/stickers";

export function useItems(id: string, deck: Deck) {
  const [items, setItems] = useState<Sticker[]>(() => (useStickers.getState().byId[id] ?? NO_STICKERS)[deck]);
  const [past, setPast] = useState<Sticker[][]>([]);
  const [future, setFuture] = useState<Sticker[][]>([]);

  // ── сохранение: при выходе и когда вкладку прячут ──
  const latest = useRef({ items, dirty: false });
  const save = useCallback(() => {
    const v = latest.current;
    if (!v.dirty) return;
    v.dirty = false;
    void saveStickers(id, deck, v.items);
  }, [id, deck]);
  useEffect(() => {
    const hide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      save();
    };
  }, [save]);
  useEffect(() => {
    // открыли раньше, чем наклейки прочитались из папки
    if (useStickers.getState().byId[id]) return;
    let on = true;
    void loadStickers(id).then(() => {
      const got = useStickers.getState().byId[id]?.[deck];
      if (!on || !got || latest.current.dirty) return;
      latest.current.items = got;
      setItems(got);
    });
    return () => {
      on = false;
    };
  }, [id, deck]);

  const put = (next: Sticker[]) => {
    setItems(next);
    latest.current = { items: next, dirty: true };
  };
  const commit = (next: Sticker[]) => {
    if (next === items) return;
    setPast([...past.slice(-60), items]);
    setFuture([]);
    put(next);
  };
  const undo = () => {
    if (!past.length) return;
    setFuture([items, ...future]);
    put(past[past.length - 1]);
    setPast(past.slice(0, -1));
  };
  const redo = () => {
    if (!future.length) return;
    setPast([...past, items]);
    put(future[0]);
    setFuture(future.slice(1));
  };
  /** Список, где у одной наклейки поменяли свойства */
  const change = (one: string, p: Partial<Sticker>) => items.map((x) => (x.id === one ? ({ ...x, ...p } as Sticker) : x));

  return { items, commit, change, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0 };
}
