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
            ? "Ваше облако. Его видите только вы, после входа."
            : kind === "disk"
              ? `Папка «${root?.name}» ${matchMedia("(pointer: coarse)").matches ? "на этом устройстве" : "на компьютере"}.`
              : "Хранится внутри браузера."}
        </p>
        <div className={u.buttons}>
          <button className="btn" onClick={() => lib.rescan()}>
            <Icon name="undo" size={16} /> {kind === "cloud" ? "Обновить" : "Перечитать"}
          </button>
          {kind === "cloud" ? (
            <Link className="btn" href="/admin/">
              <Icon name="settings" size={16} /> Вход владельца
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
      </Block>
    </Group>
  );
}
