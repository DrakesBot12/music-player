"use client";
import { create } from "zustand";
import { engine } from "@/lib/audio/engine";
import { getAudioUrl, getCoverUrl, useLibrary } from "./library";
import { toast } from "./ui";
import { resolveStyle } from "@/lib/defaults";

export type Repeat = "off" | "all" | "one";

interface PlayerState {
  queue: string[];
  index: number;
  /** Порядок до перемешивания — чтобы вернуть его */
  unshuffled: string[] | null;
  /**
   * Что уже отыграло в ЭТОМ прослушивании (старые → новые), как временная история в ЯМ.
   * Включили другой плейлист/альбом/трек — начинается заново; общая история — в library.data.history.
   */
  played: { id: string; at: number }[];
  /** Играет ли <audio> на самом деле (или идёт пауза между треками) */
  playing: boolean;
  /** Трек нужно играть, но звука ещё нет: файл ищется, качается или буферизуется */
  buffering: boolean;
  time: number; // грубое время для интерфейса (4 раза в секунду)
  duration: number;
  repeat: Repeat;
  shuffle: boolean;
  volume: number;
  muted: boolean;
  /** Пауза между треками идёт прямо сейчас */
  gapUntil: number;

  currentId(): string | null;
  playList(ids: string[], start?: number): Promise<void>;
  playId(id: string, context?: string[]): Promise<void>;
  toggle(): void;
  play(): void;
  pause(): void;
  next(auto?: boolean): Promise<void>;
  /** Очередь кончается — заранее выбрать случайный следующий трек (чтобы его можно было показать). */
  ensureNext(): void;
  prev(): Promise<void>;
  seek(t: number): void;
  playNext(id: string): void;
  enqueue(id: string): void;
  removeFromQueue(i: number): void;
  moveInQueue(from: number, to: number): void;
  jump(i: number): Promise<void>;
  cycleRepeat(): void;
  toggleShuffle(): void;
  setVolume(v: number): void;
  toggleMute(): void;
  /** Вернуть очередь и позицию, на которой остановились в прошлый раз (без автозапуска). */
  restore(): Promise<void>;
}

interface SavedSession {
  queue: string[];
  index: number;
  time: number;
  repeat: Repeat;
  shuffle: boolean;
  unshuffled: string[] | null;
  played?: { id: string; at: number }[];
}

const sessionKey = () => `msc:session:${useLibrary.getState().kind ?? "none"}`;

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

let gapTimer: ReturnType<typeof setTimeout> | null = null;
let loadToken = 0;
/** Идёт поиск файла трека (до engine.load) */
let resolvingToken = 0;
const pendingLoad = () => resolvingToken !== 0;
/** Какой трек сейчас загружен — при смене он уходит во временную историю */
let loadedId: string | null = null;
/** Начался новый контекст — уходящий трек в историю этого прослушивания не пишем */
let freshContext = false;

/** Тот же список, что играет сейчас (порядок и добавленные в конец случайные треки не важны)? */
function sameContext(ids: string[], base: string[]): boolean {
  if (!base.length || ids.length > base.length) return false;
  const a = new Set(ids);
  const b = base.slice(0, ids.length);
  return a.size === new Set(b).size && b.every((x) => a.has(x));
}

export const usePlayer = create<PlayerState>((set, get) => {
  /** Загрузить трек по индексу очереди и (по желанию) запустить. */
  const loadIndex = async (i: number, autoplay = true, startAt = 0, record = true) => {
    const id = get().queue[i];
    const t = useLibrary.getState().byId[id];
    if (!t) return;
    if (gapTimer) clearTimeout(gapTimer);
    const token = ++loadToken;
    if (autoplay) {
      resolvingToken = token;
      set({ buffering: true });
    }
    const url = await getAudioUrl(t).catch(() => null);
    if (resolvingToken === token) resolvingToken = 0;
    if (token !== loadToken) return;
    if (!url) {
      set({ buffering: false });
      syncStatus();
      toast("Файл трека не найден");
      return;
    }
    const prev = loadedId;
    const played = freshContext ? [] : get().played;
    set({
      index: i,
      time: startAt,
      duration: t.duration ?? 0,
      gapUntil: 0,
      played: !freshContext && prev && prev !== id ? [...played, { id: prev, at: Date.now() }].slice(-100) : played,
    });
    freshContext = false;
    loadedId = id;
    engine.load(url, startAt);
    syncStatus();
    if (autoplay) await engine.play();
    if (record) afterTrackChange(id);
    else updateMediaSession(id);
  };

  const afterTrackChange = (id: string) => {
    const lib = useLibrary.getState();
    lib.updateData((d) => {
      d.history = [{ id, at: Date.now() }, ...d.history.filter((h) => h.id !== id)].slice(0, 300);
    });
    updateMediaSession(id);
  };

  /** Индекс следующего трека или null, если надо брать случайный из библиотеки. */
  const nextIndex = (): number | null => {
    const { queue, index, repeat } = get();
    if (index < queue.length - 1) return index + 1;
    if (repeat === "all" && queue.length) return 0;
    return null;
  };

  const randomFromLibrary = (): string | null => {
    const all = useLibrary.getState().tracks.map((t) => t.id);
    if (!all.length) return null;
    const recent = new Set(get().queue.slice(-Math.min(all.length - 1, 30)));
    const pool = all.filter((id) => !recent.has(id));
    const src = pool.length ? pool : all;
    return src[Math.floor(Math.random() * src.length)];
  };

  return {
    queue: [],
    index: -1,
    unshuffled: null,
    played: [],
    playing: false,
    buffering: false,
    time: 0,
    duration: 0,
    repeat: "off",
    shuffle: false,
    volume: 0.8,
    muted: false,
    gapUntil: 0,

    currentId: () => get().queue[get().index] ?? null,

    async playList(ids, start = 0) {
      if (!ids.length) return;
      const { unshuffled, queue: was } = get();
      if (!sameContext(ids, unshuffled ?? was)) freshContext = true;
      let queue = ids;
      let index = start;
      if (get().shuffle) {
        const first = ids[start];
        queue = [first, ...shuffled(ids.filter((_, i) => i !== start))];
        index = 0;
        set({ unshuffled: ids });
      } else set({ unshuffled: null });
      set({ queue });
      await loadIndex(index);
    },

    async playId(id, context) {
      const cur = get().currentId();
      if (cur === id) return get().toggle();
      if (context?.length) return get().playList(context, Math.max(0, context.indexOf(id)));
      return get().playList([id], 0);
    },

    toggle() {
      // во время паузы между треками кнопка показывает «пауза» — нажатие её отменяет
      if (!engine.sounding && !engine.buffering && !(get().gapUntil > Date.now())) get().play();
      else get().pause();
    },
    play() {
      if (get().index < 0) {
        const all = useLibrary.getState().tracks.map((t) => t.id);
        if (all.length) get().playList(all, 0);
        return;
      }
      if (!engine.el?.src) {
        loadIndex(get().index);
        return;
      }
      // Файл не загрузился (сеть, формат) — пробуем загрузить заново с того же места.
      if (engine.failed) {
        loadIndex(get().index, true, engine.currentTime, false);
        return;
      }
      engine.play();
    },
    pause() {
      if (gapTimer) {
        clearTimeout(gapTimer);
        gapTimer = null;
        set({ gapUntil: 0 });
      }
      resolvingToken = 0;
      engine.pause();
      syncStatus();
    },

    async next(auto = false) {
      const { repeat } = get();
      if (auto && repeat === "one") {
        engine.seek(0);
        engine.play();
        return;
      }
      const ni = nextIndex();
      if (ni !== null) {
        if (ni === 0 && get().shuffle && get().queue.length > 2) {
          // новый круг перемешанного списка
          set({ queue: shuffled(get().queue) });
        }
        return loadIndex(ni);
      }
      // Очередь кончилась и повтора нет — случайный трек из всей библиотеки.
      const rnd = randomFromLibrary();
      if (!rnd) return;
      set({ queue: [...get().queue, rnd] });
      return loadIndex(get().queue.length - 1);
    },

    ensureNext() {
      if (get().repeat === "one" || nextIndex() !== null || get().index < 0) return;
      const rnd = randomFromLibrary();
      if (rnd) set({ queue: [...get().queue, rnd] });
    },

    async prev() {
      if (engine.currentTime > 3 || get().index <= 0) {
        engine.seek(0);
        return;
      }
      return loadIndex(get().index - 1);
    },

    seek(t) {
      engine.seek(t);
      set({ time: t });
    },

    playNext(id) {
      const { queue, index } = get();
      if (index < 0) return void get().playList([id]);
      const q = [...queue];
      q.splice(index + 1, 0, id);
      set({ queue: q });
      toast("Сыграет следующим");
    },
    enqueue(id) {
      if (get().index < 0) return void get().playList([id]);
      set({ queue: [...get().queue, id] });
      toast("Добавлено в конец очереди");
    },
    removeFromQueue(i) {
      const { queue, index } = get();
      if (i === index) return;
      const q = queue.filter((_, j) => j !== i);
      set({ queue: q, index: i < index ? index - 1 : index });
    },
    moveInQueue(from, to) {
      const { queue, index } = get();
      const q = [...queue];
      const [x] = q.splice(from, 1);
      q.splice(to, 0, x);
      let ni = index;
      if (from === index) ni = to;
      else if (from < index && to >= index) ni = index - 1;
      else if (from > index && to <= index) ni = index + 1;
      set({ queue: q, index: ni });
    },
    async jump(i) {
      await loadIndex(i);
    },

    cycleRepeat() {
      const order: Repeat[] = ["off", "all", "one"];
      const r = order[(order.indexOf(get().repeat) + 1) % 3];
      set({ repeat: r });
      toast(r === "off" ? "Повтор выключен" : r === "all" ? "Повтор списка" : "Повтор трека", "repeat");
    },

    toggleShuffle() {
      const { shuffle, queue, index, unshuffled } = get();
      if (!shuffle) {
        const cur = queue[index];
        const rest = queue.filter((_, i) => i !== index);
        set({ shuffle: true, unshuffled: queue, queue: cur ? [cur, ...shuffled(rest)] : shuffled(rest), index: cur ? 0 : -1 });
        toast("Перемешивание включено", "shuffle");
      } else {
        const cur = queue[index];
        const back = unshuffled ?? queue;
        set({ shuffle: false, unshuffled: null, queue: back, index: Math.max(0, back.indexOf(cur)) });
        toast("Перемешивание выключено", "shuffle");
      }
    },

    setVolume(v) {
      engine.setVolume(v);
      set({ volume: v, muted: false });
      engine.setMuted(false);
      useLibrary.getState().updateData((d) => {
        d.settings.volume = v;
      });
    },
    toggleMute() {
      const m = !get().muted;
      engine.setMuted(m);
      set({ muted: m });
    },

    async restore() {
      if (get().index >= 0) return;
      let saved: SavedSession | null = null;
      try {
        saved = JSON.parse(localStorage.getItem(sessionKey()) || "null");
      } catch {}
      if (!saved?.queue?.length) return;
      const byId = useLibrary.getState().byId;
      const cur = saved.queue[saved.index];
      const queue = saved.queue.filter((id) => byId[id]);
      const index = queue.indexOf(cur);
      if (index < 0) return;
      set({
        queue,
        repeat: saved.repeat ?? "off",
        shuffle: !!saved.shuffle,
        unshuffled: saved.unshuffled?.filter((id) => byId[id]) ?? null,
        played: (saved.played ?? []).filter((h) => byId[h.id]),
      });
      loadedId = null;
      freshContext = false;
      const dur = byId[cur].duration ?? 0;
      const at = Math.max(0, saved.time || 0);
      await loadIndex(index, false, dur && at > dur - 3 ? 0 : at, false);
    },
  };
});

function saveSession() {
  const s = usePlayer.getState();
  if (s.index < 0) return;
  const data: SavedSession = {
    queue: s.queue,
    index: s.index,
    time: Math.round(engine.currentTime * 10) / 10,
    repeat: s.repeat,
    shuffle: s.shuffle,
    unshuffled: s.unshuffled,
    played: s.played,
  };
  try {
    localStorage.setItem(sessionKey(), JSON.stringify(data));
  } catch {}
}

// ── связь с движком ────────────────────────────────────────────────

/** Для какой пары «текущий → следующий» уже запущена предзагрузка */
let preloadedFor: string | null = null;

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
  const ni = st.index < st.queue.length - 1 ? st.index + 1 : st.repeat === "all" ? 0 : -1;
  const curId = st.queue[st.index];
  const nextId = ni >= 0 ? st.queue[ni] : undefined;
  if (!nextId || nextId === curId) return;
  const key = `${curId}>${nextId}`;
  if (key === preloadedFor) return;
  preloadedFor = key;
  const t = useLibrary.getState().byId[nextId];
  const url = t ? await getAudioUrl(t).catch(() => null) : null;
  const now = usePlayer.getState();
  if (!url || now.queue[now.index] !== curId || now.queue[ni] !== nextId) {
    preloadedFor = null;
    return;
  }
  engine.preload(url);
}

/** Свести playing / buffering к тому, что на самом деле с <audio>. */
function syncStatus() {
  const s = usePlayer.getState();
  const playing = engine.sounding || s.gapUntil > Date.now();
  const buffering = engine.buffering || (s.buffering && engine.paused && !engine.failed && pendingLoad());
  if (playing !== s.playing || buffering !== s.buffering) usePlayer.setState({ playing, buffering });
  if ("mediaSession" in navigator && s.index >= 0) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
}

let wired = false;
export function wirePlayer() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const P = usePlayer;

  engine.on("status", syncStatus);
  engine.on("duration", () => engine.duration && P.setState({ duration: engine.duration }));
  engine.on("error", () => {
    syncStatus();
    toast(navigator.onLine === false ? "Нет интернета — трек не загрузился" : "Браузер не смог воспроизвести этот файл");
  });
  engine.on("blocked", () => toast("Браузер не дал включить звук сам — нажмите «Играть»", "play"));
  engine.on("ended", () => {
    const gap = useLibrary.getState().data.settings.gapSeconds;
    if (P.getState().repeat === "one" || gap <= 0) {
      P.getState().next(true);
      return;
    }
    P.setState({ gapUntil: Date.now() + gap * 1000 });
    syncStatus();
    gapTimer = setTimeout(() => {
      gapTimer = null;
      P.getState().next(true);
    }, gap * 1000);
  });

  // Тик интерфейса + запуск кроссфейда.
  let tick = 0;
  let slowSince = 0;
  let slowWarned = false;
  setInterval(() => {
    syncStatus(); // страховка: значок всегда равен состоянию <audio>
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
    const t = engine.currentTime;
    if (++tick % 12 === 0 && !engine.paused) saveSession(); // раз в 3 с
    if (tick % 4 === 0) maybePreload(); // раз в секунду
    if (Math.abs(t - s.time) > 0.05) P.setState({ time: t });
    const dur = engine.duration;
    const cf = useLibrary.getState().data.settings.crossfadeSeconds;
    if (cf > 0 && dur > cf * 2 && !engine.paused && !engine.isCrossfading && s.repeat !== "one" && dur - t <= cf) {
      startCrossfade(cf);
    }
    if ("mediaSession" in navigator && dur && !engine.paused) {
      try {
        navigator.mediaSession.setPositionState({ duration: dur, position: Math.min(t, dur), playbackRate: 1 });
      } catch {}
    }
  }, 250);

  // Медиаклавиши Windows, гарнитура, экран блокировки телефона.
  if ("mediaSession" in navigator) {
    const ms = navigator.mediaSession;
    const h = (a: MediaSessionAction, fn: MediaSessionActionHandler) => {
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
  }

  // Запоминаем, где остановились: очередь, трек, позиция.
  P.subscribe((s, prev) => {
    if (s.queue !== prev.queue || s.index !== prev.index || s.repeat !== prev.repeat || s.shuffle !== prev.shuffle || s.playing !== prev.playing)
      saveSession();
  });
  window.addEventListener("pagehide", saveSession);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveSession());

  // Настройки из library.json
  const applySettings = () => {
    const st = useLibrary.getState().data.settings;
    engine.setEq(st.eq, st.eqEnabled);
  };
  // Скорость — часть стиля (трек → исполнитель → общий), поэтому следим и за треком, и за данными библиотеки.
  const applyRate = () => {
    const { queue, index } = P.getState();
    const lib = useLibrary.getState();
    const t = lib.byId[queue[index]];
    const st = resolveStyle(t ?? null, lib.data);
    engine.setRate(st.speed, st.keepPitch);
  };
  P.subscribe((s, prev) => {
    if (s.queue !== prev.queue || s.index !== prev.index) applyRate();
  });
  useLibrary.subscribe((s, prev) => {
    if (s.data !== prev.data || s.byId !== prev.byId) applyRate();
  });
  applyRate();

  useLibrary.subscribe((s, prev) => {
    if (s.data.settings !== prev.data.settings) applySettings();
    if (s.status === "ready" && prev.status !== "ready") {
      engine.setVolume(s.data.settings.volume);
      P.setState({ volume: s.data.settings.volume });
      P.getState().restore();
    }
  });
  applySettings();
  if (useLibrary.getState().status === "ready") P.getState().restore();
}

async function startCrossfade(seconds: number) {
  const P = usePlayer;
  const s = P.getState();
  const { queue, index, repeat } = s;
  let ni = index < queue.length - 1 ? index + 1 : repeat === "all" ? 0 : -1;
  if (ni < 0) {
    const all = useLibrary.getState().tracks.map((t) => t.id);
    if (!all.length) return;
    const rnd = all[Math.floor(Math.random() * all.length)];
    P.setState({ queue: [...queue, rnd] });
    ni = queue.length;
  }
  const id = P.getState().queue[ni];
  const t = useLibrary.getState().byId[id];
  if (!t) return;
  const url = await getAudioUrl(t);
  if (!url) return;
  engine.crossfadeTo(url, seconds);
  P.setState({ index: ni, time: 0, duration: t.duration ?? 0 });
  useLibrary.getState().updateData((d) => {
    d.history = [{ id, at: Date.now() }, ...d.history.filter((h) => h.id !== id)].slice(0, 300);
  });
  updateMediaSession(id);
}

async function updateMediaSession(id: string) {
  if (!("mediaSession" in navigator)) return;
  const t = useLibrary.getState().byId[id];
  if (!t) return;
  const cover = await getCoverUrl(t);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album ?? "",
    artwork: cover ? [{ src: cover, sizes: "512x512" }] : [],
  });
  document.title = `${t.title} — ${t.artist}`;
}
