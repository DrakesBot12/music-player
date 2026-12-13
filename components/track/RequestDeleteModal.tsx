"use client";
import { useState } from "react";
import type { Track } from "@/lib/types";
import { requestDeletion } from "@/lib/storage/cloud";
import { toast } from "@/store/ui";
import { Modal } from "../ui/Modal";

/** Гость просит владельца удалить трек из общей библиотеки — причина обязательна. */
export function RequestDeleteModal({ track, onClose }: { track: Track; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = reason.trim().length >= 3;

  const send = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try {
      await requestDeletion(track.id, reason);
      toast("Запрос отправлен владельцу");
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Попросить удалить трек" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
        «{track.title}» — {track.artist}. Владелец сайта увидит запрос и решит, удалять ли трек.
      </p>
      <label style={{ display: "block", fontSize: 13, marginBottom: 6 }}>Причина</label>
      <textarea
        className="input"
        rows={4}
        maxLength={1000}
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Например: дубль, плохое качество, не тот трек…"
        style={{ width: "100%", resize: "vertical", minHeight: 90 }}
      />
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}>
        <button className="btn ghost" onClick={onClose}>
          Отмена
        </button>
        <button className="btn primary" disabled={!ok || busy} onClick={send}>
          {busy ? "Отправляю…" : "Отправить"}
        </button>
      </div>
    </Modal>
  );
}
