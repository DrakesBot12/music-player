"use client";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { usePrefs } from "@/store/prefs";
import { usePlayer } from "@/store/player";
import { APP_VERSION } from "@/lib/changelog";
import { useCurrentTrack } from "../hooks";
import { useAmbient } from "../theme";
import { Visualizer } from "../player/Visualizer";
import { Icon } from "../ui/Icon";
import { LIRA_MARK } from "../ui/LiraLogo";
import s from "./intro.module.css";

/** Номер большого выпуска: экран показывается один раз на каждый такой выпуск */
const INTRO = "2";

const POINTS: [string, string][] = [
  ["palette", "Сайт живёт в цветах вашей музыки: перекрашивается в обложку играющего трека. Можно оставить фирменный цвет или выбрать свой — Настройки → Вид."],
  ["expand", "Интерфейс из слоёв: страница — отдельная плашка, плеер-таблетка парит над ней. Перематывать можно прямо по таблетке."],
  ["lyrics-t", "Текст песни и история выплывают из обложки мягкой пружиной."],
  ["play", "Кнопка «Играть» — в цветах обложки: белая или чёрная по фону, значок — цвета трека."],
  ["image", "Новый логотип, окна и меню отдельными плашками, стекло на выбор, телефон в том же стиле."],
];

/** «Лира 2.0»: что нового — один раз после обновления и при первом запуске. */
export function Intro() {
  const seen = usePrefs((p) => p.introSeen);
  if (seen === INTRO) return null;
  return createPortal(<IntroScreen />, document.body);
}

function IntroScreen() {
  const track = useCurrentTrack();
  const { colors } = useAmbient(track);
  // фон течёт, только пока играет музыка; на паузе — стоит
  const playing = usePlayer((p) => p.playing);

  const close = () => {
    usePrefs.getState().setIntroSeen(INTRO);
    // список «Что нового?» про эту версию уже прочитан здесь — точку у номера версии не зажигаем
    localStorage.setItem("lira:seen-version", APP_VERSION);
  };

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  return (
    <div className={s.intro} role="dialog" aria-label="Лира 2.0">
      <div className={s.bg} aria-hidden>
        <Visualizer colors={colors} intensity={0.9} tone="dark" paused={!playing} />
        <div className={s.grain} />
      </div>
      <div className={s.inner}>
        <svg className={s.logo} width={104} height={104} viewBox="0 0 100 100" aria-hidden>
          <defs>
            <radialGradient id="intro-h" cx="50" cy="108" r="64" gradientUnits="userSpaceOnUse" gradientTransform="translate(50 108) scale(1.7 1) translate(-50 -108)">
              {[0, 0.3, 0.5, 0.62, 0.76, 0.9, 1].map((o, i) => (
                <stop key={o} offset={o} style={{ stopColor: `var(--logo-${i + 1})` }} />
              ))}
            </radialGradient>
          </defs>
          <rect width="100" height="100" rx="22" style={{ fill: "var(--logo-7)" }} />
          <rect className={s.horizon} width="100" height="100" rx="22" fill="url(#intro-h)" />
          {/* знак сначала прорисовывается контуром, потом заливается */}
          <path className={s.markLine} d={LIRA_MARK} pathLength={1} fill="none" stroke="#fff" strokeWidth={1.6} strokeLinejoin="round" />
          <path className={s.markFill} d={LIRA_MARK} fill="#fff" />
        </svg>
        <h1 className={s.title}>Лира 2.0</h1>
        <p className={s.lead}>Новый облик. И сайт теперь в цветах того, что вы слушаете.</p>
        <ul className={s.points}>
          {POINTS.map(([icon, text], i) => (
            <li key={icon} style={{ "--i": i } as React.CSSProperties}>
              <span className={s.pointIcon}>
                <Icon name={icon} size={18} />
              </span>
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <button className={`btn primary ${s.go}`} onClick={close} autoFocus>
          Поехали
        </button>
      </div>
    </div>
  );
}
