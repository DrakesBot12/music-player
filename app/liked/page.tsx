"use client";
import { useMemo, useState } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { TrackList } from "@/components/track/TrackList";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import Link from "next/link";
import { nTracks } from "@/lib/plural";
import { reorderVisible } from "@/lib/library/mergeShared";

export default function LikedPage() {
  const liked = useLibrary((l) => l.data.liked);
  const disliked = useLibrary((l) => l.data.disliked);
  const byId = useLibrary((l) => l.byId);
  const [view, setView] = useState<"liked" | "disliked">("liked");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [deleting, setDeleting] = useState(false);
  const canEdit = useLibrary((l) => l.canEdit());
  const ids = (view === "liked" ? liked : disliked).filter((id) => byId[id]);
  const selectedIds = useMemo(() => ids.filter((id) => selected.has(id)), [ids, selected]);
  const toggleSelected = (id: string) => setSelected((was) => {
    const next = new Set(was);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const removeRating = () => {
    const remove = new Set(selectedIds.length ? selectedIds : ids);
    useLibrary.getState().updateData((data) => {
      data.disliked = data.disliked.filter((id) => !remove.has(id));
    });
    setSelected(new Set());
  };
  const deleteTracks = async (all: boolean) => {
    const target = all ? ids : selectedIds;
    if (!target.length || deleting) return;
    const label = all ? "все треки с оценкой «Не нравится»" : "выбранные треки";
    if (!confirm(`Удалить ${label} из библиотеки? Файлы будут удалены, действие нельзя отменить.`)) return;
    setDeleting(true);
    try {
      for (const id of target) {
        if (!(await useLibrary.getState().deleteTrack(id))) break;
      }
      setSelected(new Set());
    } finally {
      setDeleting(false);
    }
  };
  return (
    <div className="page fade-in">
      <h1>Мне нравится</h1>
      <div className="row" role="tablist" aria-label="Оценки треков" style={{ marginBottom: 16 }}>
        <button className="btn" role="tab" aria-selected={view === "liked"} onClick={() => { setView("liked"); setSelected(new Set()); }}>
          <Icon name="heart" size={16} /> Нравится
        </button>
        <button className="btn" role="tab" aria-selected={view === "disliked"} onClick={() => { setView("disliked"); setSelected(new Set()); }}>
          <Icon name="heart-off" size={16} /> Не нравится
        </button>
      </div>
      <div className="row" style={{ marginBottom: 20 }}>
        <button className="btn primary" onClick={() => usePlayer.getState().playList(ids, 0)} disabled={!ids.length}>
          <Icon name="play" size={16} /> Слушать
        </button>
        <span className="muted">{nTracks(ids.length)}</span>
        {view === "disliked" && (
          <>
            <button className="btn ghost" onClick={removeRating} disabled={!ids.length || !canEdit}>
              Убрать оценку{selectedIds.length ? ` · ${selectedIds.length}` : " со всех"}
            </button>
            <button className="btn ghost danger" onClick={() => void deleteTracks(selectedIds.length === 0)} disabled={!ids.length || !canEdit || deleting}>
              <Icon name="trash" size={15} /> {deleting ? "Удаляю…" : selectedIds.length ? `Удалить выбранные · ${selectedIds.length}` : "Удалить всё"}
            </button>
          </>
        )}
      </div>
      <TrackList
        ids={ids}
        selection={view === "disliked" ? { selected, toggle: toggleSelected } : undefined}
        reorder={view === "liked" ? (from, to) =>
          useLibrary.getState().updateData((d) => {
            d.liked = reorderVisible(d.liked, (id) => !!byId[id], from, to);
          })
        : undefined}
        empty={
          <EmptyState
            icon={view === "liked" ? "heart" : "heart-off"}
            title={view === "liked" ? "Пока ничего не отмечено" : "Нет треков с оценкой «Не нравится»"}
            text={view === "liked" ? "Нажмите сердечко у трека — он появится здесь." : "Отметьте трек как не понравившийся на экране блокировки или в меню «Ещё»."}
          >
            {view === "liked" && <Link className="btn primary" href="/library/"><Icon name="music" size={16} /> Открыть треки</Link>}
          </EmptyState>
        }
      />
    </div>
  );
}
