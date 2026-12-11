"use client";
import { useLibrary } from "@/store/library";
import Link from "next/link";
import { TrackList } from "@/components/track/TrackList";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";

export default function HistoryPage() {
  const history = useLibrary((l) => l.data.history);
  const ids = history.map((h) => h.id);
  return (
    <div className="page fade-in">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>История</h1>
        {ids.length > 0 && (
          <button
            className="btn small ghost"
            onClick={() =>
              useLibrary.getState().updateData((d) => {
                d.history = [];
              })
            }
          >
            Очистить
          </button>
        )}
      </div>
      <TrackList
        ids={ids}
        empty={
          <EmptyState icon="history" title="История пуста" text="Здесь появятся треки, которые вы слушали.">
            <Link className="btn primary" href="/library/">
            <Icon name="music" size={16} /> Открыть треки
          </Link>
          </EmptyState>
        }
      />
    </div>
  );
}
