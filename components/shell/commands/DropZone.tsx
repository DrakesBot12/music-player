"use client";
import { useEffect } from "react";
import { collectDropped } from "@/lib/library/drop";
import { importFrom } from "../../track/importFrom";
import { useUI } from "@/store/ui";
import s from "../layout/shell.module.css";

/** Перетаскивание файлов и папок в любое место окна. */
export function DropZone() {
  const dragging = useUI((u) => u.dragging);

  useEffect(() => {
    let depth = 0;
    const isFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!isFiles(e)) return;
      // Внутри панелей (фон, текст, шрифты) свои зоны перетаскивания.
      if ((e.target as HTMLElement)?.closest?.("[data-own-drop]")) return;
      depth++;
      useUI.getState().setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) useUI.getState().setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (isFiles(e)) e.preventDefault();
    };
    const drop = async (e: DragEvent) => {
      if (!isFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      useUI.getState().setDragging(false);
      if ((e.target as HTMLElement)?.closest?.("[data-own-drop]")) return;
      const dt = e.dataTransfer;
      await importFrom((onError) => collectDropped(dt, onError));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  if (!dragging) return null;
  return (
    <div className={s.drop}>
      <div className={s.dropBox}>
        Отпустите, чтобы добавить
        <p>Аудиофайлы, папки треков (аудио + обложка + .lrc + фон) или zip-архив</p>
      </div>
    </div>
  );
}
