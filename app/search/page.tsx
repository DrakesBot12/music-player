"use client";
import { useMemo, useState } from "react";
import { useLibrary } from "@/store/library";
import { TrackList } from "@/components/track/TrackList";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";

export default function SearchPage() {
  const tracks = useLibrary((l) => l.tracks);
  const [q, setQ] = useState("");
  const ids = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return tracks
      .filter((t) => {
        const hay = `${t.title} ${t.artist} ${t.album ?? ""} ${t.id}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .map((t) => t.id);
  }, [tracks, q]);

  return (
    <div className="page fade-in">
      <h1>Поиск</h1>
      <input
        className="input"
        autoFocus
        style={{ height: 52, fontSize: 18, borderRadius: 14, marginBottom: 24, maxWidth: 640 }}
        placeholder="Трек, исполнитель или альбом"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {q.trim() && (
        <TrackList
          ids={ids}
          empty={
            <EmptyState icon="search" title="Ничего не нашлось" text={`В вашей библиотеке нет ничего похожего на «${q.trim()}».`}>
              <button className="btn" onClick={() => setQ("")}>
                <Icon name="close" size={16} /> Очистить поиск
              </button>
            </EmptyState>
          }
        />
      )}
    </div>
  );
}
