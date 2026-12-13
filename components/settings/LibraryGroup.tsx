"use client";
import { useState } from "react";
import Link from "next/link";
import { exportZip } from "@/lib/library/exportZip";
import { nTracks } from "@/lib/plural";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { DuplicatesButton } from "../track/DuplicatesButton";
import { Icon } from "../ui/Icon";
import { Block, Group } from "./ui";
import u from "./settings.module.css";

export function LibraryGroup() {
  const kind = useLibrary((l) => l.kind);
  const root = useLibrary((l) => l.root);
  const count = useLibrary((l) => l.tracks.length);
  const isAdmin = useLibrary((l) => l.isAdmin);
  const lib = useLibrary.getState();
  const [zipping, setZipping] = useState(false);
  const saveZip = async () => {
    if (!root) return;
    try {
      if ((await exportZip(root, () => setZipping(true))) === "disk") toast("Архив сохранён");
    } catch (e) {
      toast(`Не получилось: ${(e as Error).message}`);
    } finally {
      setZipping(false);
    }
  };
  return (
    <Group id="library" title="Библиотека" where={nTracks(count)}>
      <Block>
        <p>
          {kind === "cloud"
            ? `Общая библиотека сайта, её видят все. ${isAdmin ? "Вы вошли как владелец." : "Лайки, история и эквалайзер только ваши."}`
            : kind === "disk"
              ? `Папка «${root?.name}» на компьютере.`
              : "Хранится внутри браузера."}
        </p>
        <div className={u.buttons}>
          <button className="btn" onClick={() => lib.rescan()}>
            <Icon name="undo" size={16} /> {kind === "cloud" ? "Обновить" : "Перечитать"}
          </button>
          {kind === "cloud" ? (
            <Link className="btn" href="/admin/">
              <Icon name="settings" size={16} /> {isAdmin ? "Запросы на удаление" : "Вход для владельца"}
            </Link>
          ) : (
            <button className="btn" onClick={saveZip} disabled={zipping}>
              <Icon name="download" size={16} /> {zipping ? "Собираю zip…" : "Скачать всё в zip"}
            </button>
          )}
          <button
            className="btn"
            onClick={() => {
              if (confirm("Открыть другую библиотеку? Текущая останется на месте.")) lib.switchLibrary();
            }}
          >
            <Icon name="folder" size={16} /> Другая библиотека
          </button>
          <DuplicatesButton />
        </div>
        {kind !== "cloud" && (
          <p>Чтобы перенести музыку на телефон, скачайте zip и выберите его на телефоне: «Треки», затем «Добавить треки».</p>
        )}
      </Block>
    </Group>
  );
}
