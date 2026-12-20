"use client";
import { useEffect, useState } from "react";
import { inApp } from "@/lib/native";
import { nTracks, plural } from "@/lib/plural";
import { adoptRoot } from "@/lib/storage/fs";
import { acceptJoin, endJoin, missingFrom, offerJoin, startJoin, take, useDevices } from "@/store/devices";
import { useLibrary } from "@/store/library";
import { useSync, withOthers } from "@/store/sync";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { Scanner } from "./Scanner";
import { pickFolder, pickInside, type Target } from "./target";
import s from "./devices.module.css";

/** Подключение к компьютеру: камера → нашли → где хранить музыку → подключено */
export function JoinDevice() {
  const code = useDevices((d) => d.join?.code ?? null);
  const pc = useDevices((d) => d.join?.pc ?? null);
  const offline = useDevices((d) => !!d.join?.offline);
  const status = useLibrary((l) => l.status);
  const kind = useLibrary((l) => l.kind);
  const root = useLibrary((l) => l.root);
  const [slow, setSlow] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const stage = useDevices((d) => d.join?.stage);
  const dropped = useDevices((d) => d.dropped);
  const near = useDevices((d) => (pc ? d.near[pc.id] : undefined));
  const choice = useDevices((d) => d.choice);
  const tracks = useLibrary((l) => l.byId);
  const data = useLibrary((l) => l.data);

  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setSlow(true), 15_000);
    return () => clearTimeout(timer);
  }, [code]);

  const others = useSync(withOthers);

  const ready = status === "ready" && kind !== "cloud" && !!root;
  useEffect(() => {
    if (pc && ready) void offerJoin();
  }, [pc, ready]);

  const into = async (pick: () => Promise<Target>) => {
    setNote(null);
    try {
      const t = await pick();
      await adoptRoot(t.handle, t.kind);
      await useLibrary.getState().init();
    } catch (e) {
      console.warn(e);
      if ((e as DOMException).name !== "AbortError") setNote("Сюда сохранить не получилось. Попробуйте другую папку.");
    }
  };

  const count = missingFrom(near, choice, tracks, data, dropped);
  const box = (title: string, body: React.ReactNode) => (
    <Modal sheet title={title} onClose={endJoin}>
      <div className={s.form}>
        {body}
        {note && (
          <p className={s.warn} role="alert">
            {note}
          </p>
        )}
      </div>
    </Modal>
  );

  if (!code)
    return box(
      "Подключить к компьютеру",
      <>
        <ol className={s.steps}>
          <li>На компьютере откройте Лиру, «Настройки», «Мои устройства».</li>
          <li>Нажмите «Добавить устройство».</li>
          <li>Наведите камеру на код.</li>
        </ol>
        <Scanner onCode={startJoin} />
      </>,
    );
  if (!pc)
    return box(
      "Ищу компьютер",
      <>
        <p>{offline ? "Нет интернета: он нужен, чтобы устройства нашли друг друга." : "Не закрывайте на компьютере окно с кодом."}</p>
        {slow && (
          <>
            <p className={s.warn}>Долго не находит? Закройте окно с кодом на компьютере, откройте его снова и наведите камеру ещё раз.</p>
            <div className={s.actions}>
              <button
                className="btn primary"
                onClick={() => {
                  setSlow(false);
                  startJoin(null);
                }}
              >
                Навести камеру ещё раз
              </button>
            </div>
          </>
        )}
      </>,
    );
  if (!ready) {
    if (status === "init" || status === "loading") return box("Подключаю…", <p>Открываю библиотеку…</p>);
    const folders = "showDirectoryPicker" in window;
    return box(
      "Где хранить музыку?",
      <>
        <p>«{pc.name}» на связи. Выберите место для песен на этом устройстве.</p>
        <div className={s.actions}>
          {folders && (
            <button className="btn primary" onClick={() => into(pickFolder)}>
              <Icon name="folder" size={18} /> В папке на устройстве
            </button>
          )}
          <button className={`btn ${folders ? "" : "primary"}`} onClick={() => into(pickInside)}>
            <Icon name="music" size={18} /> Внутри Лиры
          </button>
        </div>
        <p>
          {folders
            ? "В папке песни видны другим плеерам и останутся, даже если удалить Лиру."
            : inApp
              ? "Песни удалятся вместе с приложением."
              : "Добавьте Лиру на экран «Домой», чтобы телефон не стёр песни."}
        </p>
      </>,
    );
  }
  if (stage === "ask") {
    const mine = [
      data.liked.length && `${data.liked.length} ${plural(data.liked.length, "лайк", "лайка", "лайков")}`,
      data.playlists.length && `${data.playlists.length} ${plural(data.playlists.length, "плейлист", "плейлиста", "плейлистов")}`,
    ].filter(Boolean);
    return box(
      "Сложить лайки вместе?",
      <>
        {mine.length > 0 && (
          <p>
            Здесь {mine.join(" и ")}. После подключения к «{pc.name}» лайки, плейлисты и история с обоих устройств сложатся в общие списки.
          </p>
        )}
        {others && <p>Сейчас это устройство подключено к другим. От них оно отключится.</p>}
        <p>Сначала сохраню копию здешних списков. Вернуть их можно будет 30 дней: «Настройки», «Мои устройства».</p>
        <div className={s.actions}>
          <button className="btn primary" onClick={() => void acceptJoin()}>
            Сложить вместе
          </button>
          <button className="btn" onClick={endJoin}>
            Не подключать
          </button>
        </div>
      </>,
    );
  }
  if (stage === "failed")
    return box(
      "Не подключилось",
      <>
        <p>Не получилось записать в папку с музыкой. Проверьте, что она на месте и на устройстве есть свободное место.</p>
        <div className={s.actions}>
          <button className="btn primary" onClick={() => void acceptJoin()}>
            Попробовать снова
          </button>
        </div>
      </>,
    );
  if (stage !== "joined") return box("Подключаю…", <p>Соединяю с «{pc.name}»…</p>);
  return box(
    "Подключено",
    <>
      <p className={s.big}>
        <Icon name="check" size={18} /> {pc.name}
      </p>
      <p>Лайки, плейлисты и история теперь общие.</p>
      {near && <p>{count ? `Там есть песни, которых здесь нет: ${nTracks(count)}.` : "Вся музыка оттуда уже здесь."}</p>}
      <div className={s.actions}>
        {count > 0 && (
          <button
            className="btn primary"
            onClick={() => {
              endJoin();
              void take(pc.id);
            }}
          >
            <Icon name="download" size={18} /> Перенести музыку
          </button>
        )}
        <button className={`btn ${count ? "" : "primary"}`} onClick={endJoin}>
          {count ? "Потом" : "Готово"}
        </button>
      </div>
    </>,
  );
}
