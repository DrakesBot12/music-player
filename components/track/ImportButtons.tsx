"use client";
import { expandZips, fromFileList } from "@/lib/library";
import { useLibrary } from "@/store/library";
import { Icon } from "../ui/Icon";
import { DuplicatesButton } from "./DuplicatesButton";

/** Кнопки добавления треков: файлы, папка, zip. Перетаскивание работает в любом месте окна. */
export function ImportButtons() {
  const importing = useLibrary((l) => l.importing);
  const run = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = await expandZips(fromFileList(list));
    await useLibrary.getState().importFiles(files);
  };
  return (
    <div className="row" style={{ flexWrap: "wrap" }}>
      {importing ? (
        // Во время импорта та же кнопка останавливает его и удаляет уже добавленное.
        <button
          className="btn primary"
          onClick={() => useLibrary.getState().cancelImport()}
          title="Остановить и удалить добавленное"
        >
          <Icon name="close" size={18} /> Добавляю {importing.done}/{importing.total}… · Стоп
        </button>
      ) : (
        <label className="btn primary">
          <Icon name="plus" size={18} /> Добавить треки
          <input
            type="file"
            multiple
            hidden
            accept="audio/*,video/mp4,.lrc,.zip,image/*"
            onChange={(e) => {
              run(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      )}
      <label className="btn">
        <Icon name="folder" size={18} /> Папку
        <input
          type="file"
          hidden
          multiple
          ref={(el) => {
            if (el) el.setAttribute("webkitdirectory", "");
          }}
          onChange={(e) => {
            run(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {!importing && <DuplicatesButton />}
    </div>
  );
}
