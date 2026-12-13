"use client";
import { create } from "zustand";
import { NO_STICKERS, type Deck, type Sticker, type Stickers } from "@/lib/stickers";
import { useLibrary } from "./library";
import { toast } from "./ui";

/** Наклейки на кассетах и пластинках: в памяти держим последние, остальные читаются из папки трека, когда он заиграет */
export const useStickers = create<{ byId: Record<string, Stickers> }>(() => ({ byId: {} }));

const KEEP = 12;
const keep = (id: string, items: Stickers) => {
  const old = Object.entries(useStickers.getState().byId).filter(([k]) => k !== id);
  useStickers.setState({ byId: Object.fromEntries([...old.slice(-KEEP), [id, items]]) });
};

export async function loadStickers(id: string) {
  if (useStickers.getState().byId[id]) return;
  const root = useLibrary.getState().root;
  const items = await useLibrary.getState().readStickers(id);
  if (useLibrary.getState().root === root && !useStickers.getState().byId[id]) keep(id, items);
}

export async function saveStickers(id: string, deck: Deck, list: Sticker[]) {
  const items = { ...(useStickers.getState().byId[id] ?? NO_STICKERS), [deck]: list };
  keep(id, items);
  try {
    await useLibrary.getState().writeStickers(id, items);
  } catch (e) {
    toast(`Наклейки не сохранились: ${(e as Error).message}`);
  }
}

useLibrary.subscribe((s, was) => {
  if (s.kind !== was.kind || s.root !== was.root) useStickers.setState({ byId: {} });
});
