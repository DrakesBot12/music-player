"use client";
import { useCallback, useState } from "react";
import { me } from "@/lib/devices/me";
import { nTracks } from "@/lib/plural";
import { missingFrom, moving, push, startJoin, take, useDevices } from "@/store/devices";
import { useLibrary } from "@/store/library";
import { disconnect, turnSyncOff, undoJoin, useSync } from "@/store/sync";
import { toast } from "@/store/ui";
import { useTouch } from "../hooks";
import { Block, Group } from "../settings/ui";
import u from "../settings/settings.module.css";
import { AddDevice } from "./AddDevice";
import s from "./devices.module.css";

const day = (at: number) => {
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString() ? "сегодня" : d.toLocaleDateString("ru", { day: "numeric", month: "long" });
};
const clock = (at: number) =>
  Date.now() - at < 60_000 ? "только что" : new Date(at).toLocaleString("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** Настройки → «Мои устройства»: кто подключён, перенос музыки, подключить и отключить */
export function DevicesGroup() {
  const touch = useTouch();
  const { devices, at, failed, before } = useSync();
  const dropped = useDevices((d) => d.dropped);
  const [wait, setWait] = useState(false);
  // чтение часов при отрисовке не обновится само, поэтому один раз при открытии настроек
  const [opened] = useState(() => Date.now());
  const near = useDevices((d) => d.near);
  const move = useDevices((d) => d.move);
  const choice = useDevices((d) => d.choice);
  const tracks = useLibrary((l) => l.byId);
  const data = useLibrary((l) => l.data);
  const count = useLibrary((l) => l.tracks.length);
  const [adding, setAdding] = useState(false);
  const closeAdd = useCallback(() => setAdding(false), []);
  const self = me();
  const others = [
    ...Object.values(near).map((n) => ({ id: n.id, name: n.name, at: n.seen })),
    ...Object.values(devices).filter((d) => !near[d.id] && !d.gone),
  ]
    .filter((d) => d.id !== self.id)
    .sort((a, b) => b.at - a.at);

  const leave = async () => {
    if (!confirm("Отключить это устройство? Музыка, лайки и плейлисты останутся здесь, но больше не будут общими с другими устройствами.")) return;
    await turnSyncOff().catch(() => toast("Не получилось: папка с музыкой сейчас недоступна"));
  };

  const work = async (job: () => Promise<void>) => {
    setWait(true);
    try {
      await job();
      return true;
    } catch (e) {
      console.warn(e);
      toast("Не получилось. Нужен интернет и доступ к папке с музыкой, попробуйте ещё раз", undefined, 6000);
      return false;
    } finally {
      setWait(false);
    }
  };
  const part = async (d: { id: string; name: string }) => {
    const old = Object.values(devices).filter((x) => !x.gone && !x.pub && x.id !== d.id && x.id !== self.id);
    const again = old.length ? ` Эти устройства придётся подключить заново: ${old.map((x) => x.name).join(", ")}.` : "";
    if (!confirm(`Отключить «${d.name}»? Общих лайков и плейлистов у него больше не будет, даже если сейчас он выключен или потерян. Музыка, которая уже на нём, останется там.${again}`)) return;
    if (await work(() => disconnect(d.id))) toast(`«${d.name}» отключён`, "check");
  };
  const undo = async () => {
    if (
      !confirm(
        `Вернуть здешние лайки, плейлисты и историю, какими они были до подключения «${before!.name}»? ${before!.way === "in" ? "Это устройство отключится от остальных" : `«${before!.name}» отключится`}. Изменённое после подключения уйдёт в запасной файл в папке с музыкой.`,
      )
    )
      return;
    if (await work(undoJoin)) toast("Лайки и плейлисты как до подключения", "check");
  };

  const row = (d: { id: string; name: string; at: number }) => {
    const n = near[d.id];
    const fresh = missingFrom(n, choice, tracks, data, dropped);
    const busy = moving(move);
    let text = `Последний раз на связи: ${day(d.at)}. Чтобы перенести музыку, откройте там Лиру.`;
    if (n?.ids) text = fresh ? `На связи. Там ${nTracks(n.count)}, здесь не хватает: ${fresh}.` : "На связи. Вся музыка оттуда уже здесь.";
    else if (n) text = self.phone ? "На связи." : `На связи. Там ${nTracks(n.count)}, здесь ${count}.`;
    return (
      <div className={s.device} key={d.id} role="group" aria-label={d.name}>
        <div>
          <b>{d.name}</b>
          <p>{text}</p>
          <button className={s.part} disabled={wait || (busy && move!.with.id === d.id)} onClick={() => void part(d)} aria-label={`Отключить «${d.name}»`}>
            Отключить
          </button>
        </div>
        {busy && move!.with.id === d.id ? (
          <div className={s.acts}>
            <button className="btn small primary" onClick={() => useDevices.setState({ open: true, choose: null })}>
              {move!.run.total ? `Переносится: ${Math.round(move!.run.share * 100)}%` : "Переносится…"}
            </button>
          </div>
        ) : (
          n &&
          (n.ids || !self.phone) && (
            <div className={s.acts}>
              <button className="btn small ghost" disabled={busy} onClick={() => useDevices.setState({ open: true, choose: d.id })}>
                Изменить
              </button>
              <button className="btn small primary" disabled={busy} onClick={() => (n.ids ? void take(d.id) : push(d.id))}>
                {!n.ids ? "Перенести музыку" : fresh ? "Забрать музыку" : "Проверить"}
              </button>
            </div>
          )
        )}
      </div>
    );
  };

  return (
    <Group
      id="devices"
      title="Мои устройства"
      where={!others.length ? undefined : failed ? "Нет связи, попробую ещё раз сама" : at ? `Сверено: ${clock(at)}` : "Сверяю…"}
    >
      {others.map(row)}
      <Block>
        <p>
          {others.length
            ? "Лайки, плейлисты и история общие на всех этих устройствах. В облаке лежит зашифрованная копия, ключ к ней есть только у них."
            : `${touch ? "Подключите телефон к компьютеру" : "Подключите телефон"}: лайки, плейлисты и история станут общими, а музыку можно будет перенести по Wi-Fi.`}
        </p>
        <div className={u.buttons}>
          <button
            className={`btn ${others.length ? "" : "primary"}`}
            onClick={() => (touch ? startJoin(null) : setAdding(true))}
          >
            {!touch ? "Добавить устройство" : others.length ? "Подключить к другому компьютеру" : "Подключить к компьютеру"}
          </button>
          {others.length > 0 && (
            <button className="btn" onClick={leave}>
              Отключить это устройство
            </button>
          )}
        </div>
      </Block>
      {before && opened - before.at < 30 * 86400_000 && (
        <Block>
          <p>
            {new Date(before.at).toLocaleDateString("ru", { day: "numeric", month: "long" })} подключили «{before.name}», и списки сложились вместе. Копия прежних лайков и плейлистов сохранена.
          </p>
          <div className={u.buttons}>
            <button className="btn" disabled={wait} onClick={() => void undo()}>
              Вернуть как было до подключения
            </button>
          </div>
        </Block>
      )}
      {adding && <AddDevice onClose={closeAdd} />}
    </Group>
  );
}
