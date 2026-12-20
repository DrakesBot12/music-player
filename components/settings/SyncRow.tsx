"use client";
import { useState } from "react";
import { toast } from "@/store/ui";
import { turnSyncOff, turnSyncOn, useSync } from "@/store/sync";
import { Switch } from "../panels/controls";
import { Row } from "./ui";

const when = (at: number) =>
  Date.now() - at < 60_000 ? "только что" : new Date(at).toLocaleString("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** Лайки и плейлисты одинаковые на своих устройствах */
export function SyncRow() {
  const { on, at, failed, busy } = useSync();
  const [wait, setWait] = useState(false);
  const flip = async (v: boolean) => {
    if (wait) return;
    setWait(true);
    try {
      if (v) await turnSyncOn();
      else await turnSyncOff();
    } catch (e) {
      console.warn(e);
      toast("Не получилось: папка с музыкой сейчас недоступна");
    } finally {
      setWait(false);
    }
  };
  const hint = !on
    ? "Одинаковые лайки, плейлисты и история на ваших устройствах. Включится сама, когда передадите музыку на телефон."
    : failed
      ? "Сейчас не получается свериться. Всё сохранено на устройстве, попробую ещё раз сама."
      : busy && !at
        ? "Сверяю…"
        : at
          ? `Сверено: ${when(at)}. В облаке лежит зашифрованная копия, прочитать её могут только ваши устройства.`
          : "Чтобы подключить телефон, передайте на него музыку кнопкой выше.";
  return (
    <Row label="Синхронизация" hint={hint}>
      <Switch value={on} onChange={flip} />
    </Row>
  );
}
