"use client";
import { useMemo, useState } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { TrackList } from "@/components/track/TrackList";
import { ImportButtons } from "@/components/track/ImportButtons";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import Link from "next/link";
import { Seg } from "@/components/panels/controls";
import { RateList } from "@/components/wave/RateList";

type Sort = "added" | "title" | "artist";

export default function LibraryPage() {
  const any = useLibrary((l) => l.tracks.length > 0);
  const [tab, setTab] = useState<"all" | "rate">("all");
  return (
    <div className="page fade-in">
      <h1>Треки</h1>
      {any && (
        <div style={{ marginBottom: 20 }}>
          <Seg
            value={tab}
            options={[
              ["all", "Все треки"],
              ["rate", "Оценить метки"],
            ]}
            onChange={setTab}
          />
        </div>
      )}
      {any && tab === "rate" ? <RateList /> : <AllTracks />}
    </div>
  );
}

function AllTracks() {
  const tracks = useLibrary((l) => l.tracks);
  const [sort, setSort] = useState<Sort>("added");
  const [q, setQ] = useState("");

  const ids = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle
      ? tracks.filter((t) => `${t.title} ${t.artist} ${t.album ?? ""}`.toLowerCase().includes(needle))
      : [...tracks];
    if (sort === "title") list.sort((a, b) => a.title.localeCompare(b.title, "ru"));
    else if (sort === "artist") list.sort((a, b) => a.artist.localeCompare(b.artist, "ru") || a.title.localeCompare(b.title, "ru"));
    else list.sort((a, b) => b.addedAt - a.addedAt);
    return list.map((t) => t.id);
  }, [tracks, sort, q]);

  return (
    <>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 20 }}>
        <button className="btn" onClick={() => usePlayer.getState().playList(ids, 0)} disabled={!ids.length}>
          <Icon name="play" size={16} /> Слушать
        </button>
        <ImportButtons />
        <Link href="/history/" className="btn mobile-only">
          <Icon name="history" size={16} /> История
        </Link>
        <span className="grow" />
        <input className="input" style={{ width: 220 }} placeholder="Фильтр" aria-label="Фильтр по названию, исполнителю или альбому" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ width: 170 }} aria-label="Порядок треков" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="added">Сначала новые</option>
          <option value="title">По названию</option>
          <option value="artist">По исполнителю</option>
        </select>
        <button className="icon-btn" title="Перечитать папку" aria-label="Перечитать папку" onClick={() => useLibrary.getState().rescan()}>
          <Icon name="undo" size={18} />
        </button>
      </div>
      <TrackList
        ids={ids}
        empty={
          q.trim() ? (
            <EmptyState icon="search" title="Ничего не нашлось" text={`Ни в названиях, ни в исполнителях нет «${q.trim()}».`}>
              <button className="btn" onClick={() => setQ("")}>
                <Icon name="close" size={16} /> Сбросить фильтр
              </button>
            </EmptyState>
          ) : (
            <EmptyState icon="folder" title="Библиотека пуста" text="Перетащите сюда аудиофайлы или папки треков — или выберите их кнопкой.">
              <ImportButtons />
            </EmptyState>
          )
        }
      />
    </>
  );
}
