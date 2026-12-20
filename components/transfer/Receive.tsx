"use client";
import { useEffect, useRef, useState } from "react";
import { get, set } from "idb-keyval";
import { inApp, revive } from "@/lib/native";
import { nTracks } from "@/lib/plural";
import { adoptRoot } from "@/lib/storage/fs";
import { startGuest, trackCount, type Guest, type GuestState } from "@/lib/transfer/guest";
import { isCode } from "@/lib/transfer/link";
import { sizeText } from "@/lib/transfer/messages";
import { parcelSize } from "@/lib/transfer/offer";
import { freeSpace, RESERVE, TARGET_KEY } from "@/lib/transfer/space";
import { cloudConfigured } from "@/lib/storage/cloud";
import { Icon } from "../ui/Icon";
import { LiraLogo } from "../ui/LiraLogo";
import { BrandBackdrop } from "../shell/BrandBackdrop";
import g from "../shell/shell.module.css";
import { pickFolder, pickInside, type Target } from "./target";
import { Progress } from "./Progress";
import s from "./transfer.module.css";

/** Страница, на которую ведёт QR-код: куда сохранить, ход приёма, открыть музыку */
export function Receive() {
  const [st, setSt] = useState<GuestState | null>(null);
  const [bad, setBad] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [before, setBefore] = useState<Target | null>(null);
  const [free, setFree] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const guest = useRef<Guest | null>(null);

  useEffect(() => {
    let off = false;
    const begin = () => {
      const code = location.hash.slice(1);
      guest.current?.stop();
      guest.current = null;
      const ok = cloudConfigured && isCode(code);
      setBad(!ok);
      if (ok) guest.current = startGuest(code, (x) => !off && setSt(x));
    };
    begin();
    // навели камеру на новый код, а страница уже открыта
    window.addEventListener("hashchange", begin);
    get<Target>(TARGET_KEY).then((t) => !off && t && setBefore({ ...t, handle: revive(t.handle) }), () => {});
    void freeSpace().then((f) => !off && setFree(f));
    return () => {
      off = true;
      window.removeEventListener("hashchange", begin);
      guest.current?.stop();
    };
  }, []);

  const phase = st?.run.phase;
  const running = phase === "run" || (phase === "lost" && !!target);
  useEffect(() => {
    if (!running) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [running]);

  const start = async (pick: () => Promise<Target | null>) => {
    setNote(null);
    try {
      const t = await pick();
      if (!t) return;
      await set(TARGET_KEY, t).catch(() => {});
      setTarget(t);
      setBefore(t);
      await guest.current?.into(t.handle);
    } catch (e) {
      console.warn(e);
      setNote((e as DOMException).name === "AbortError" ? null : "Сюда сохранить не получилось. Попробуйте другую папку или сохраните внутри Лиры.");
    }
  };
  const again = async (t: Target) => {
    if (t.kind === "disk" && (await t.handle.requestPermission({ mode: "readwrite" })) !== "granted") return null;
    return t;
  };
  const listen = async () => {
    if (target) await adoptRoot(target.handle, target.kind);
    location.replace("/");
  };

  const card = (title: string, body: React.ReactNode) => (
    <div className={g.gate}>
      <BrandBackdrop />
      <div className={`${g.gateCard} card fade-in`}>
        <div className={s.card}>
          <LiraLogo size={56} className={g.gateLogo} />
          <h1>{title}</h1>
          {body}
        </div>
      </div>
    </div>
  );

  if (bad)
    return card(
      "Передача музыки",
      <>
        <p>На компьютере откройте Лиру, затем «Настройки», «Передать на телефон», и наведите камеру на код.</p>
        <div className={s.actions}>
          <button className="btn" onClick={() => location.replace("/")}>
            Открыть Лиру
          </button>
        </div>
      </>,
    );
  if (!st || !st.offer)
    return card(
      "Ищу компьютер",
      <p>
        {phase === "offline"
          ? "Нет интернета: он нужен, чтобы устройства нашли друг друга."
          : "Оба устройства должны быть в одном Wi-Fi, а окно с кодом на компьютере открыто. Не соединяется дольше минуты — выключите VPN на обоих."}
      </p>,
    );

  const { offer, run } = st;
  if (phase === "done")
    return card(
      "Музыка на месте",
      <>
        <p>
          {target?.kind === "disk" ? `Лежит в папке «${target.handle.name}», её видно в «Файлах».` : "Лежит внутри Лиры, слушать можно без интернета."}
          {st.missed > 0 && ` Не дошло файлов: ${st.missed}. Передайте ещё раз, поедут только они.`}
        </p>
        {st.gone.length > 0 && (
          <div className={s.warn}>
            На том устройстве удалены {nTracks(st.gone.length)}, а здесь они остались.
            <div className={s.end} style={{ marginTop: 12 }}>
              <button className="btn small danger" onClick={() => guest.current?.dropGone()}>
                Удалить и здесь
              </button>
            </div>
          </div>
        )}
        <div className={s.actions}>
          <button className="btn primary" onClick={listen}>
            <Icon name="play" size={18} /> Слушать
          </button>
        </div>
      </>,
    );
  if (phase === "failed" || phase === "stopped")
    return card(
      phase === "failed" ? "Передача остановилась" : "Остановлено",
      <>
        <p>{phase === "failed" ? st.error : `Дошло ${run.done} из ${run.total}. Продолжить можно сейчас или в другой раз: дошедшее заново качаться не будет.`}</p>
        <div className={s.actions}>
          {target && (
            <button className="btn primary" onClick={() => start(() => again(target))}>
              Продолжить
            </button>
          )}
          {target && (
            <button className="btn" onClick={listen}>
              Слушать то, что дошло
            </button>
          )}
        </div>
      </>,
    );
  if (running) return card(offer.full ? "Принимаю библиотеку" : "Принимаю музыку", <Progress run={run} note={inApp ? "Экран можно погасить, Лиру не закрывайте." : "Не гасите экран и не закрывайте Лиру."} onHalt={() => guest.current?.halt()} />);

  const size = offer.parcels.reduce((n, p) => n + parcelSize(p), 0);
  const tight = free != null && !before && free < size + RESERVE;
  const folders = "showDirectoryPicker" in window;
  return card(
    "Куда сохранить?",
    <>
      <p>
        {nTracks(trackCount(offer))}, примерно {sizeText(size)}.
        {before ? " Поедет только то, чего здесь ещё нет." : ` Свободного места нужно не меньше ${sizeText(size + RESERVE)}: остальное — запас, чтобы телефон не тормозил.`}
      </p>
      {tight && (
        <p className={s.warn} role="alert">
          Похоже, места не хватит: браузер видит около {sizeText(free)}. Освободите память или выберите на компьютере качество поменьше.
        </p>
      )}
      {note && (
        <p className={s.warn} role="alert">
          {note}
        </p>
      )}
      <div className={s.actions}>
        {before && (
          <button className="btn primary" onClick={() => start(() => again(before))}>
            <Icon name={before.kind === "disk" ? "folder" : "music"} size={18} /> {before.kind === "disk" ? `В папку «${before.handle.name}», как в прошлый раз` : "Внутри Лиры, как в прошлый раз"}
          </button>
        )}
        {before?.kind !== "browser" && (
          <button className={`btn ${before ? "" : "primary"}`} onClick={() => start(pickInside)}>
            <Icon name="music" size={18} /> Внутри Лиры
          </button>
        )}
        {folders && (
          <button className="btn" onClick={() => start(pickFolder)}>
            <Icon name="folder" size={18} /> {before ? "В другую папку" : "В папку на устройстве"}
          </button>
        )}
      </div>
      <p className={g.gateHint}>
        {inApp
          ? "В папке музыку видно другим плеерам, и она останется, даже если удалить Лиру. Внутри Лиры она удалится вместе с приложением."
          : folders
          ? "В папке музыку видно другим плеерам, но телефон просит доступ к ней при каждом запуске. Внутри Лиры вопросов не будет, только установите Лиру на экран, чтобы телефон не стёр музыку."
          : "Здесь браузер не умеет сохранять в папку, поэтому музыка будет внутри Лиры. Добавьте Лиру на экран «Домой», чтобы телефон её не стёр."}
      </p>
    </>,
  );
}
