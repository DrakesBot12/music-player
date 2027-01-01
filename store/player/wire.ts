"use client";
// Связь плеера с движком: тик, предзагрузка, кроссфейд, медиаклавиши, настройки.
import { engine } from "@/lib/audio/engine";
import { getAudioUrl, useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { sleepTick, useSleep } from "@/store/sleep";
import { useWave, warmWave } from "@/store/wave";
import { resolveStyle } from "@/lib/defaults";
import { playEnded, playLogged, playStarted, playTick } from "@/lib/stats/play";
import { addToHistory, brokenSkip, flushVolume, pushPosition, saveSession, syncStatus, trackChanged, updateMediaSession, usePlayer } from "./store";
import { upNext } from "./queue";
import { run } from "./run";

// ── связь с движком ────────────────────────────────────────────────

/** Для какой пары «текущий → следующий» уже запущена предзагрузка и какой файл (null — ещё ищем) */
let preloadedFor: { key: string; url: string | null } | null = null;

/**
 * Предзагрузка следующего трека: когда текущий уже спокойно играет,
 * начинаем грузить следующий во второй <audio> — переключение без ожидания.
 */
async function maybePreload() {
  const s = usePlayer.getState();
  if (s.index < 0 || s.repeat === "one") return;
  if (!engine.sounding || engine.buffering || engine.isCrossfading || engine.currentTime < 3) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return; // режим экономии трафика
  s.ensureNext();
  const st = usePlayer.getState();
  const curId = st.queue[st.index];
  const nextId = upNext(st)?.id;
  if (!nextId || nextId === curId) return;
  const key = `${curId}>${nextId}`;
  // Ушли с трека и быстро вернулись — пара та же, а предзагрузка уже сброшена.
  if (preloadedFor?.key === key && (!preloadedFor.url || engine.hasPreload(preloadedFor.url))) return;
  const mine = { key, url: null as string | null };
  preloadedFor = mine;
  const t = useLibrary.getState().byId[nextId];
  const url = t ? await getAudioUrl(t).catch(() => null) : null;
  const now = usePlayer.getState();
  if (preloadedFor !== mine) return;
  if (!url || now.queue[now.index] !== curId || upNext(now)?.id !== nextId) {
    preloadedFor = null;
    return;
  }
  mine.url = url;
  engine.preload(url);
}

let wired = false;
export function wirePlayer() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const P = usePlayer;

  engine.on("status", syncStatus);
  engine.on("duration", () => {
    if (!engine.duration) return;
    P.setState({ duration: engine.duration });
    pushPosition();
  });
  engine.on("error", () => {
    syncStatus();
    if (navigator.onLine === false) return toast("Нет интернета — трек не загрузился");
    const s = P.getState();
    const t = useLibrary.getState().byId[s.queue[s.index]];
    if (brokenSkip(t?.title ?? "Трек", "файл повреждён или браузер его не понимает")) void s.next();
  });
  engine.on("blocked", () => toast("Браузер не дал включить звук сам — нажмите «Играть»", "play"));
  engine.on("ended", () => {
    playTick(engine.currentTime, false, engine.playbackRate, engine.duration);
    playEnded("done");
    // таймер сна «до конца трека»: дальше не идём
    if (useSleep.getState().atEnd) {
      useSleep.getState().stop();
      syncStatus();
      saveSession();
      return;
    }
    const gap = useLibrary.getState().data.settings.gapSeconds;
    if (P.getState().repeat === "one" || gap <= 0) {
      P.getState().next(true);
      return;
    }
    P.setState({ gapUntil: Date.now() + gap * 1000 });
    syncStatus();
    run.gapTimer = setTimeout(() => {
      run.gapTimer = null;
      P.getState().next(true);
    }, gap * 1000);
  });

  // Тик интерфейса + запуск кроссфейда.
  let tick = 0;
  let slowSince = 0;
  let slowWarned = false;
  setInterval(() => {
    syncStatus(); // страховка: значок всегда равен состоянию <audio>
    if (sleepTick()) {
      P.getState().pause();
      useSleep.getState().stop();
    }
    const s = P.getState();
    if (s.index < 0) return;
    // Долго нет звука — сказать, что происходит.
    if (s.buffering) {
      slowSince ||= Date.now();
      if (!slowWarned && Date.now() - slowSince > 8000) {
        slowWarned = true;
        toast(navigator.onLine === false ? "Нет интернета — трек ждёт сеть" : "Трек долго загружается — сеть или сервер отвечают медленно, он заиграет, как только догрузится");
      }
    } else {
      slowSince = 0;
      slowWarned = false;
    }
    if (engine.sounding) run.broken = 0;
    const t = engine.currentTime;
    // Доиграл и пошёл снова (повтор одного) — это новое прослушивание.
    const cur = s.queue[s.index];
    if (engine.sounding && !playLogged() && cur === run.loadedId) {
      const tr = useLibrary.getState().byId[cur];
      if (tr) playStarted(tr, "repeat", t < 2 ? 0 : t, run.startedFrom);
    }
    playTick(t, engine.sounding, engine.playbackRate, engine.duration);
    if (++tick % 12 === 0 && !engine.paused) saveSession(); // раз в 3 с
    if (tick % 4 === 0) maybePreload(); // раз в секунду
    if (Math.abs(t - s.time) > 0.05) P.setState({ time: t });
    const dur = engine.duration;
    const cf = useLibrary.getState().data.settings.crossfadeSeconds;
    if (cf > 0 && !useSleep.getState().atEnd && dur > cf * 2 && !engine.paused && !engine.isCrossfading && s.repeat !== "one" && dur - t <= cf) {
      startCrossfade(cf);
    }
    if (!engine.paused) pushPosition();
  }, 250);

  // Медиаклавиши Windows, гарнитура, экран блокировки телефона.
  if ("mediaSession" in navigator) {
    const ms = navigator.mediaSession;
    const h = (a: MediaSessionAction | "like" | "dislike", fn: MediaSessionActionHandler) => {
      try {
        ms.setActionHandler(a, fn);
      } catch {}
    };
    h("play", () => P.getState().play());
    h("pause", () => P.getState().pause());
    h("nexttrack", () => P.getState().next());
    h("previoustrack", () => P.getState().prev());
    h("seekto", (d) => d.seekTime != null && P.getState().seek(d.seekTime));
    h("seekbackward", () => P.getState().seek(engine.currentTime - 10));
    h("seekforward", () => P.getState().seek(engine.currentTime + 10));
    h("like", () => {
      const id = P.getState().currentId();
      if (id && !useLibrary.getState().data.liked.includes(id)) useLibrary.getState().toggleLike(id);
    });
    h("dislike", () => {
      const id = P.getState().currentId();
      if (id && !useLibrary.getState().data.disliked.includes(id)) useLibrary.getState().toggleDislike(id);
    });
  }

  // Запоминаем, где остановились: очередь, трек, позиция.
  P.subscribe((s, prev) => {
    if (s.queue !== prev.queue || s.index !== prev.index || s.repeat !== prev.repeat || s.shuffle !== prev.shuffle || s.playing !== prev.playing)
      saveSession();
  });
  window.addEventListener("pagehide", () => {
    flushVolume();
    saveSession();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    flushVolume();
    saveSession();
  });

  // Настройки из library.json. Объект настроек новый при любом изменении данных (лайк, история),
  // поэтому трогаем движок, только когда поменялись сами значения.
  let eqWas = "";
  const applySettings = () => {
    const st = useLibrary.getState().data.settings;
    const key = JSON.stringify([st.eq, st.eqEnabled]);
    if (key === eqWas) return;
    eqWas = key;
    engine.setEq(st.eq, st.eqEnabled);
  };
  // Скорость и обработка звука — часть стиля (трек → исполнитель → общий), поэтому следим и за треком, и за данными библиотеки.
  let rateWas = "";
  const applyRate = () => {
    const { queue, index } = P.getState();
    const lib = useLibrary.getState();
    const t = lib.byId[queue[index]];
    const st = resolveStyle(t ?? null, lib.data);
    const key = `${st.speed}|${st.keepPitch}|${st.fx}|${st.fxLevel}`;
    if (key === rateWas) return;
    rateWas = key;
    engine.setRate(st.speed, st.keepPitch);
    engine.setFx(st.fx, st.fxLevel);
  };
  P.subscribe((s, prev) => {
    if (s.queue !== prev.queue || s.index !== prev.index) applyRate();
  });
  useLibrary.subscribe((s, prev) => {
    if (s.data !== prev.data || s.byId !== prev.byId) applyRate();
  });
  applyRate();

  useLibrary.subscribe((s, prev) => {
    // Другая библиотека — старая очередь ей не принадлежит (аудит B-02).
    if (prev.kind && s.kind !== prev.kind) P.getState().reset();
    else if (s.byId !== prev.byId && s.status === "ready") P.getState().prune();
    // играющую переименовали или сменили обложку — экран блокировки и вкладка тоже узнают
    const cur = P.getState().currentId();
    if (cur && s.byId[cur] && s.byId[cur] !== prev.byId[cur]) updateMediaSession(cur);
    if (s.data.settings !== prev.data.settings) applySettings();
    if (s.status === "ready" && prev.status !== "ready") {
      engine.setVolume(s.data.settings.volume);
      P.setState({ volume: s.data.settings.volume });
      P.getState().restore();
    }
  });
  useWave.subscribe((s, prev) => s.settings !== prev.settings && P.getState().retuneWave());
  P.subscribe((s, prev) => s.playing && !prev.playing && warmWave());
  applySettings();
  if (useLibrary.getState().status === "ready") P.getState().restore();
}

/** Переход уже готовится (ищем файл следующего) — тик не должен запустить второй */
let crossfadeStarting = false;

async function startCrossfade(seconds: number) {
  if (crossfadeStarting || run.targetIndex != null) return;
  const P = usePlayer;
  P.getState().ensureNext();
  const { index } = P.getState();
  const id = upNext(P.getState())?.id;
  const t = id ? useLibrary.getState().byId[id] : null;
  if (!t || !id) return;
  const token = run.loadToken;
  crossfadeStarting = true;
  const url = await getAudioUrl(t).catch(() => null);
  crossfadeStarting = false;
  // Пока искали файл, могли нажать паузу, перемотать, сменить трек или очередь.
  const now = P.getState();
  if (!url || token !== run.loadToken || engine.paused || engine.duration - engine.currentTime > seconds + 0.5) return;
  const n = upNext(now);
  if (now.index !== index || n?.id !== id) return;
  playEnded("done");
  run.startedHow = "auto";
  run.wanted = true;
  engine.crossfadeTo(url, seconds);
  P.setState({ queue: n.queue, index: n.index, time: 0, duration: t.duration ?? 0, played: trackChanged(id) });
  addToHistory(id);
  updateMediaSession(id);
}
