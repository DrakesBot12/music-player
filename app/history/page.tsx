"use client";
import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLibrary } from "@/store/library";
import { statsHere } from "@/lib/stats/base";
import { dayFromKey, dayKey } from "@/lib/stats/days";
import { TrackList } from "@/components/track/TrackList";
import { Calendar } from "@/components/history/Calendar";
import { WordsTab } from "@/components/history/Words";
import { Seg } from "@/components/panels/controls";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";

type View = "recent" | "calendar" | "words";

export default function HistoryPage() {
  return (
    <Suspense>
      <HistoryInner />
    </Suspense>
  );
}

function HistoryInner() {
  const history = useLibrary((l) => l.data.history);
  const params = useSearchParams();
  const router = useRouter();
  const ids = history.map((h) => h.id);
  // календарь и слова — из статистики, а она копится только на компьютере
  const stats = statsHere();
  const want = params.get("view");
  const view: View = stats && (want === "calendar" || want === "words") ? want : "recent";
  const open = (v: View, day?: number) =>
    router.replace(v === "recent" ? "/history/" : `/history/?view=${v}${day != null ? `&day=${dayKey(day)}` : ""}`, { scroll: false });
  return (
    <div className="page fade-in">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>История</h1>
        {view === "recent" && ids.length > 0 && (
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
      {stats && (
        <div style={{ marginBottom: 24 }}>
          <Seg<View>
            value={view}
            options={[
              ["recent", "Недавнее"],
              ["calendar", "Календарь"],
              ["words", "Слова"],
            ]}
            onChange={(v) => open(v)}
          />
        </div>
      )}
      {view === "calendar" && <Calendar day={dayFromKey(params.get("day"))} onDay={(n) => open("calendar", n)} />}
      {view === "words" && <WordsTab />}
      {view === "recent" && (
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
      )}
    </div>
  );
}
