"use client";
import { useState } from "react";
import type { Track } from "@/lib/types";
import { findDuplicateGroups } from "@/lib/library/dupes";
import { remapStats } from "@/lib/stats/actions";
import { removeTrack } from "@/store/devices";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { toast } from "@/store/ui";
import { formatDur } from "../hooks";
import { plural } from "@/lib/plural";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";

/** «Удалить дубликаты»: находит повторы в библиотеке и после подтверждения удаляет лишние копии. */
export function useDuplicates() {
  const canEdit = useLibrary((l) => l.canEdit());
  const count = useLibrary((l) => l.tracks.length);
  const [groups, setGroups] = useState<Track[][] | null>(null);

  const scan = () => {
    const { tracks, data } = useLibrary.getState();
    const g = findDuplicateGroups(tracks, data.liked);
    if (!g.length) toast("Дубликатов не нашлось — всё чисто");
    else setGroups(g);
  };

  return { can: canEdit && count > 1, scan, modal: groups && <DuplicatesModal groups={groups} onClose={() => setGroups(null)} /> };
}

export function DuplicatesButton() {
  const { can, scan, modal } = useDuplicates();
  if (!can) return null;
  return (
    <>
      <button className="btn" onClick={scan} title="Найти одинаковые треки и оставить по одному">
        <Icon name="trash" size={18} /> Удалить дубликаты
      </button>
      {modal}
    </>
  );
}

function DuplicatesModal({ groups, onClose }: { groups: Track[][]; onClose: () => void }) {
  // какой трек в группе оставить (по умолчанию — первый: с текстом/обложкой/фоном)
  const [keep, setKeep] = useState<string[]>(() => groups.map((g) => g[0].id));
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const extra = groups.reduce((a, g) => a + g.length - 1, 0);

  const run = async () => {
    const lib = useLibrary.getState();
    const plan = groups.map((g, i) => ({ keep: keep[i], remove: g.map((t) => t.id).filter((id) => id !== keep[i]) }));
    const to = new Map<string, string>();
    for (const p of plan) for (const id of p.remove) to.set(id, p.keep);
    const swap = (id: string) => to.get(id) ?? id;
    const uniq = (ids: string[]) => [...new Set(ids)];

    // лайки, плейлисты и история переезжают на оставленный трек — ничего не теряем
    lib.updateData((d) => {
      d.liked = uniq(d.liked.map(swap));
      d.playlists = d.playlists.map((p) => ({ ...p, trackIds: uniq(p.trackIds.map(swap)) }));
      d.history = d.history.map((h) => ({ ...h, id: swap(h.id) }));
    }, { quiet: true });
    await remapStats(to);
    // очередь плеера — тоже (текущий трек не трогаем, чтобы не оборвать музыку)
    const P = usePlayer.getState();
    const cur = P.queue[P.index];
    usePlayer.setState({ queue: P.queue.map((id) => (id === cur ? id : swap(id))) });

    const ids = [...to.keys()].filter((id) => id !== cur);
    setBusy({ done: 0, total: ids.length });
    let done = 0;
    for (const id of ids) {
      const t = lib.byId[id];
      if (t && (await removeTrack(t, "here"))) done++;
      setBusy({ done, total: ids.length });
    }
    toast(`Удалено дубликатов: ${done}${ids.length < to.size ? " (играющий сейчас — оставлен)" : ""}`);
    onClose();
  };

  return (
    <Modal title={`Дубликаты: ${groups.length} ${plural(groups.length, "группа", "группы", "групп")}`} onClose={busy ? () => {} : onClose} wide>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.55, fontSize: 13 }}>
        В каждой группе останется один трек — отмеченный. Лайки, плейлисты и история перейдут на него. Остальные копии удалятся из библиотеки
        {useLibrary.getState().kind === "disk" ? " вместе с папками на диске" : ""}.
      </p>
      <div style={{ maxHeight: "55vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 14, margin: "8px 0 14px" }}>
        {groups.map((g, gi) => (
          <div key={g[0].id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {g.map((t) => {
              const on = keep[gi] === t.id;
              return (
                <label
                  key={t.id}
                  className="row"
                  style={{ gap: 10, padding: "6px 8px", borderRadius: 10, cursor: "pointer", background: on ? "var(--bg-2)" : undefined, opacity: on ? 1 : 0.6 }}
                >
                  <input type="radio" name={`g${gi}`} checked={on} onChange={() => setKeep((k) => k.map((x, i) => (i === gi ? t.id : x)))} />
                  <Cover track={t} size={36} radius={6} />
                  <span className="grow" style={{ minWidth: 0 }}>
                    <span className="ellipsis" style={{ display: "block", fontWeight: 600 }}>{t.title}</span>
                    <span className="ellipsis muted" style={{ display: "block", fontSize: 12 }}>
                      {t.artist}
                      {t.album ? ` · ${t.album}` : ""}
                    </span>
                  </span>
                  <span className="muted" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                    {t.hasLyrics ? "текст · " : ""}
                    {t.duration ? formatDur(t.duration) : ""}
                  </span>
                  <span style={{ fontSize: 12, width: 72, textAlign: "right", color: on ? "#6ee7a0" : "var(--text-3)" }}>{on ? "оставить" : "удалить"}</span>
                </label>
              );
            })}
          </div>
        ))}
      </div>
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button className="btn ghost" onClick={onClose} disabled={!!busy}>
          Отмена
        </button>
        <button className="btn danger" onClick={run} disabled={!!busy}>
          {busy ? `Удаляю ${busy.done}/${busy.total}…` : `Удалить копии: ${extra}`}
        </button>
      </div>
    </Modal>
  );
}
