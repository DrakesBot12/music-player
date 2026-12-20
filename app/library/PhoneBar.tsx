"use client";
import { useRef } from "react";
import { useRouter } from "next/navigation";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useDuplicates } from "@/components/track/DuplicatesButton";
import { importFiles } from "@/components/track/ImportButtons";
import { Icon } from "@/components/ui/Icon";
import { Menu, type MenuItem, useMenu } from "@/components/ui/Menu";
import { SORTS, type Sort } from "./sorts";
import s from "./library.module.css";

/** «Треки» на телефоне: слушать и добавить, под ними поиск и порядок; редкое — в меню «Ещё» */
export function PhoneBar({ ids, q, setQ, sort, setSort }: { ids: string[]; q: string; setQ: (v: string) => void; sort: Sort; setSort: (v: Sort) => void }) {
  const router = useRouter();
  const importing = useLibrary((l) => l.importing);
  const dupes = useDuplicates();
  const add = useMenu({ align: "end" });
  const more = useMenu({ align: "end" });
  const order = useMenu({ align: "end" });
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);

  const addItems: MenuItem[] = [
    { label: "Добавить треки", icon: "music", onClick: () => files.current?.click() },
    { label: "Добавить папку", icon: "folder", onClick: () => folder.current?.click() },
  ];
  const moreItems: MenuItem[] = [
    { label: "История", icon: "history", onClick: () => router.push("/history/") },
    { label: "Перечитать папку", icon: "undo", onClick: () => useLibrary.getState().rescan() },
    ...(dupes.can && !importing ? [{ label: "Удалить дубликаты", icon: "trash", onClick: dupes.scan }] : []),
  ];
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    void importFiles(e.target.files);
    e.target.value = "";
  };

  return (
    <div className={s.bar}>
      <input ref={files} type="file" multiple hidden accept="audio/*,video/mp4,.lrc,.zip,image/*" onChange={pick} />
      <input
        ref={(el) => {
          folder.current = el;
          el?.setAttribute("webkitdirectory", "");
        }}
        type="file"
        multiple
        hidden
        onChange={pick}
      />
      <div className={s.line}>
        <button className={`btn primary ${s.play}`} onClick={() => usePlayer.getState().playList(ids, 0)} disabled={!ids.length}>
          <Icon name="play" size={16} /> Слушать
        </button>
        {!importing && (
          <button className={s.round} onClick={add.open} aria-label="Добавить">
            <Icon name="plus" />
          </button>
        )}
        <button className={s.round} onClick={more.open} aria-label="Ещё действия">
          <Icon name="more" />
        </button>
      </div>
      {importing && (
        <button className="btn" onClick={() => useLibrary.getState().cancelImport()}>
          <Icon name="close" size={18} /> Добавляю {importing.done}/{importing.total}… · Стоп
        </button>
      )}
      <div className={s.line}>
        <div className={s.find}>
          <Icon name="search" size={18} />
          <input className="input" placeholder="Найти в треках" aria-label="Фильтр по названию, исполнителю или альбому" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className={`btn ${s.sort}`} onClick={order.open} aria-label={`Порядок: ${SORTS[sort].long}`}>
          {SORTS[sort].short} <Icon name="down" size={16} />
        </button>
      </div>
      {add.anchor && <Menu anchor={add.anchor} items={addItems} onClose={add.close} />}
      {more.anchor && <Menu anchor={more.anchor} items={moreItems} onClose={more.close} />}
      {order.anchor && (
        <Menu
          anchor={order.anchor}
          items={(Object.keys(SORTS) as Sort[]).map((k) => ({ label: SORTS[k].long, icon: k === sort ? "check" : undefined, onClick: () => setSort(k) }))}
          onClose={order.close}
        />
      )}
      {dupes.modal}
    </div>
  );
}
