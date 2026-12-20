"use client";
import { PHONE } from "@/lib/phone";
// Телефонное «назад» закрывает то, что сверху: меню, окно, панель, плеер — и только потом листает страницы.
import { useEffect, useRef } from "react";
import { inApp } from "@/lib/native";
import { useUI } from "@/store/ui";

type Layer = { close: () => void };
const layers: Layer[] = [];

/** Открыто меню или окно (панели и плеер живут в useUI и сюда не входят) */
export const hasLayer = () => layers.length > 0;

/** Пока компонент на экране, «назад» закрывает его */
export function useBackLayer(close: () => void) {
  const now = useRef(close);
  useEffect(() => {
    now.current = close;
  });
  useEffect(() => {
    const me: Layer = { close: () => now.current() };
    layers.push(me);
    arm();
    return () => {
      layers.splice(layers.indexOf(me), 1);
      arm();
    };
  }, []);
}

function anythingOpen() {
  const u = useUI.getState();
  return hasLayer() || u.fullscreen || u.queueOpen;
}

/** Закрыть верхнее; false — закрывать нечего */
function closeTop(): boolean {
  if (!anythingOpen()) return false;
  const u = useUI.getState();
  const top = layers.at(-1);
  if (top) top.close();
  else if (u.wallpaper) u.setWallpaper(false);
  else if (u.panel) u.setPanel(null);
  else if (u.queueOpen) u.setQueueOpen(false);
  else if (u.bigText && matchMedia(PHONE).matches) u.setBigText(false);
  else u.setFullscreen(false);
  return true;
}

interface Watcher {
  onclose: (() => void) | null;
  destroy(): void;
}
let watcher: Watcher | null = null;
let wired = false;

/** В браузере и установленном сайте «назад» ловит CloseWatcher; в приложении для Android спрашивает MainActivity */
function arm() {
  const Make = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
  if (!wired || !Make || inApp || !matchMedia("(pointer: coarse)").matches) return;
  if (!anythingOpen()) {
    watcher?.destroy();
    watcher = null;
  } else if (!watcher) {
    const w = (watcher = new Make());
    w.onclose = () => {
      if (watcher === w) watcher = null;
      // Esc на клавиатуре у каждого окна свой, второй раз не закрываем
      if (performance.now() - escAt > 200) closeTop();
      setTimeout(arm, 100);
    };
  }
}
let escAt = -1000;

export function wireBack() {
  wired = true;
  Object.assign(window, { __liraBack: closeTop });
  const esc = (e: KeyboardEvent) => e.key === "Escape" && (escAt = performance.now());
  window.addEventListener("keydown", esc, true);
  const off = useUI.subscribe(arm);
  return () => {
    wired = false;
    window.removeEventListener("keydown", esc, true);
    off();
    watcher?.destroy();
    watcher = null;
  };
}
