"use client";
import { useLibrary } from "@/store/library";
import { TrackList } from "@/components/track/TrackList";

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
      <TrackList ids={ids} empty="Здесь появятся треки, которые вы слушали." />
    </div>
  );
}
