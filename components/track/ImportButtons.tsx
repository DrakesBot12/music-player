"use client";
import { expandZips, fromFileList } from "@/lib/library/drop";
import { useLibrary } from "@/store/library";
import { Icon } from "../ui/Icon";
import { importFrom } from "./importFrom";
import { DuplicatesButton } from "./DuplicatesButton";

export async function importFiles(list: FileList | null) {
  if (!list?.length) return;
  const picked = fromFileList(list); // до ожиданий: поле выбора сразу очищается
  await importFrom((onError) => expandZips(picked, onError));
}

/** Кнопки добавления треков: файлы, папка, zip. Перетаскивание работает в любом месте окна. */
export function ImportButtons() {
  const importing = useLibrary((l) => l.importing);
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
              void importFiles(e.target.files);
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
            void importFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {!importing && <DuplicatesButton />}
    </div>
  );
}
