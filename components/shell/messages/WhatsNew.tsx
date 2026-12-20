"use client";
import { useState } from "react";
import { APP_VERSION, CHANGELOG, formatReleaseDate } from "@/lib/changelog";
import { Modal } from "../../ui/Modal";
import { usePrefs } from "@/store/prefs";
import { useLibrary } from "@/store/library/index";
import { useSync } from "@/store/sync";
import { useUI } from "@/store/ui";
import { copyText, makeReport } from "@/lib/report";
import s from "../layout/shell.module.css";

const SEEN_KEY = "lira:seen-version";

/** Значок версии в углу (как в ЯМ). Клик — «Что нового?». Точка — пока новую версию не открывали. */
export function VersionBadge() {
  const [open, setOpen] = useState(false);
  // рисуется только в браузере (после открытия библиотеки), так что localStorage уже доступен
  const [fresh, setFresh] = useState(() => typeof window !== "undefined" && localStorage.getItem(SEEN_KEY) !== APP_VERSION);
  // закрыли экран «Лира 2.0» — о новой версии уже рассказали, точку гасим
  const intro = usePrefs((p) => p.introSeen);
  const [introWas, setIntroWas] = useState(intro);
  if (introWas !== intro) {
    setIntroWas(intro);
    setFresh(false);
  }

  const show = () => {
    setOpen(true);
    setFresh(false);
    try {
      localStorage.setItem(SEEN_KEY, APP_VERSION);
    } catch {}
  };

  return (
    <>
      <button className={s.version} onClick={show} title="Что нового?" aria-label={`${fresh ? "Новая версия" : "Версия"} ${APP_VERSION}. Что нового?`}>
        {APP_VERSION}
        {fresh && <span className={s.versionDot} aria-hidden />}
      </button>
      {open && <WhatsNewModal onClose={() => setOpen(false)} />}
    </>
  );
}

/** Для Настроек (на телефоне боковой панели с версией нет): «Лира 1.1.3 · Что нового?» */
export function VersionLine() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn ghost" onClick={() => setOpen(true)}>
        Лира {APP_VERSION} · Что нового?
      </button>
      <button className="btn ghost" onClick={() => void copyReport()} title="Что-то не так — пришлите этот текст">
        Скопировать отчёт
      </button>
      {open && <WhatsNewModal onClose={() => setOpen(false)} />}
    </>
  );
}

async function copyReport() {
  const lib = useLibrary.getState();
  const sync = useSync.getState();
  const text = makeReport({
    Библиотека: lib.kind === "disk" ? "папка на диске" : lib.kind === "browser" ? "в браузере" : lib.kind === "cloud" ? "облако" : "не выбрана",
    Состояние: lib.status,
    Песен: lib.tracks.length,
    "Лайков и плейлистов": `${lib.data.liked.length} и ${lib.data.playlists.length}`,
    Сверка: !sync.on ? "выключена" : sync.failed ? "не прошла" : sync.at ? `была ${new Date(sync.at).toLocaleString("ru-RU")}` : "ещё не было",
    "Устройств в сверке": Object.keys(sync.devices).length,
    Сеть: navigator.onLine ? "есть" : "нет",
  });
  const ok = await copyText(text);
  useUI.getState().toast(ok ? "Отчёт скопирован — пришлите его, если что-то не так" : "Скопировать не вышло");
}

function WhatsNewModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Что нового?" onClose={onClose}>
      <div className={s.releases}>
        {CHANGELOG.map((r) => (
          <section key={r.version} className={s.release}>
            <div className={s.releaseHead}>
              <b>{r.version}</b>
              <span className="muted">{formatReleaseDate(r.date)}</span>
            </div>
            {r.intro && <p className={s.releaseIntro}>{r.intro}</p>}
            <ul className={s.releaseList}>
              {r.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
