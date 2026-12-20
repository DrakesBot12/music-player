"use client";
import { useState, useSyncExternalStore } from "react";
import { useLibrary } from "@/store/library/index";
import { APP_VERSION } from "@/lib/changelog";
import { inApp } from "@/lib/native";
import { startJoin } from "@/store/devices";
import { useTouch } from "../../hooks";
import { cloudConfigured, signedIn } from "@/lib/storage/cloud";
import { OwnerLogin } from "../../settings/OwnerLogin";
import { Icon } from "../../ui/Icon";
import { LiraLogo } from "../../ui/LiraLogo";
import { BrandBackdrop } from "../layout/BrandBackdrop";
import s from "../layout/shell.module.css";

const TREE = `Моя музыка/
  library.json        плейлисты, лайки, настройки
  fonts/              свои шрифты
  Плюшевый мишка/
    audio.mp3
    cover.jpg
    lyrics.lrc
    background.mp4
    track.json`;

const noop = () => () => {};

export function LibraryGate() {
  const status = useLibrary((st) => st.status);
  const kind = useLibrary((st) => st.kind);
  const progress = useLibrary((st) => st.progress);
  const joins = useTouch() && cloudConfigured;
  const [login, setLogin] = useState(false);
  const { chooseDisk, chooseBrowser, chooseCloud, grant, switchLibrary } = useLibrary.getState();
  const hasDisk = useSyncExternalStore(
    noop,
    () => "showDirectoryPicker" in window,
    () => false,
  );

  if (status === "init" || status === "loading") {
    return (
      <div className={s.gate}>
        <BrandBackdrop />
        <div className={`${s.gateCard} fade-in`}>
          <LiraLogo size={64} className={s.gateLogo} />
          <h1>Лира</h1>
          <p>{progress?.total ? `Читаю библиотеку: ${progress.done} из ${progress.total}` : "Открываю библиотеку…"}</p>
          <small className={s.gateVersion}>{APP_VERSION}</small>
        </div>
      </div>
    );
  }

  if (status === "unsupported") {
    return (
      <div className={s.gate}>
        <BrandBackdrop />
        <div className={`${s.gateCard} card`}>
          <h1>Браузер не подходит</h1>
          <p>Нужен свежий Chrome, Edge, Яндекс Браузер или Safari 17+. В них есть хранилище для файлов.</p>
        </div>
      </div>
    );
  }

  if (status === "need-permission") {
    return (
      <div className={s.gate}>
        <BrandBackdrop />
        <div className={`${s.gateCard} card fade-in`}>
          <span className={s.logoMark} style={{ width: 56, height: 56, borderRadius: 16, margin: "0 auto" }}>
            <Icon name="folder" size={26} />
          </span>
          <h1>С возвращением</h1>
          <p>{inApp ? "Телефон закрыл доступ к папке с музыкой. Выберите её ещё раз." : "Браузер просит заново подтвердить доступ к папке с музыкой. Это один клик."}</p>
          <div className={s.gateActions}>
            <button className="btn primary" onClick={inApp ? chooseDisk : grant}>
              {inApp ? "Выбрать папку" : "Открыть библиотеку"}
            </button>
            <button className="btn ghost" onClick={switchLibrary}>
              Выбрать другую папку
            </button>
          </div>
          {kind === "disk" && !inApp && (
            <p className={s.gateHint}>
              {matchMedia("(pointer: coarse)").matches
                ? "На телефоне Chrome спрашивает про папку при каждом запуске, так он устроен."
                : "Чтобы не нажимать это каждый раз, установите приложение (значок в адресной строке) — Chrome запомнит доступ."}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={s.gate}>
        <BrandBackdrop />
      <div className={`${s.gateCard} card fade-in`}>
        <LiraLogo size={64} className={s.gateLogo} />
        <h1>Где будет музыка?</h1>
        <p>
          Каждый трек — отдельная папка: аудио, обложка, текст и фон лежат рядом. Музыка остаётся у вас, в интернет ничего не уходит.
        </p>
        <div className={s.gateTree}>{TREE}</div>
        <div className={s.gateActions}>
          {joins && (
            <button className="btn primary" onClick={() => startJoin(null)}>
              Подключить к компьютеру
            </button>
          )}
          {hasDisk && (
            <button className={`btn ${joins ? "" : "primary"}`} onClick={chooseDisk}>
              <Icon name="folder" size={18} /> Выбрать папку на устройстве
            </button>
          )}
          <button className={`btn ${hasDisk || joins ? "" : "primary"}`} onClick={chooseBrowser}>
            <Icon name={inApp ? "music" : "globe"} size={18} /> {inApp ? "Хранить внутри Лиры" : "Хранить внутри браузера"}
          </button>
        </div>
        <p className={s.gateHint}>
          {hasDisk
            ? "Папку можно выбрать пустую — треки добавите перетаскиванием. Можно выбрать и уже готовую папку с треками."
            : "Этот браузер не умеет открывать папки, поэтому библиотека хранится внутри него. Треки добавляются файлами или zip-архивом."}
        </p>
        {cloudConfigured &&
          (login ? (
            <div className={s.gateLogin}>
              <OwnerLogin onDone={chooseCloud} />
            </div>
          ) : (
            <button className="btn ghost small" onClick={() => (signedIn() ? chooseCloud() : setLogin(true))}>
              Вход для владельца
            </button>
          ))}
      </div>
    </div>
  );
}
