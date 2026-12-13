"use client";
import { create } from "zustand";
import { engine } from "@/lib/audio/engine";
import { getAudioUrl, getCoverUrl, useLibrary } from "./library";
import { toast } from "./ui";
import { useWave, warmWave, waveContext, waveNext } from "./wave";
import { resolveStyle } from "@/lib/defaults";
import { type PlayHow, playEnded, playLogged, playStarted, playTick } from "@/lib/stats";

export type Repeat = "off" | "all" | "one";

interface PlayerState {
  queue: string[];
  index: number;
  /** Порядок до перемешивания — чтобы вернуть его */
  unshuffled: string[] | null;
  /** Порядок следующего круга при «повторе всего» с перемешиванием; годится, пока очередь — та самая of */
  nextRound: { of: string[]; ids: string[] } | null;
  /** Играет «Моя волна»: следующий трек подбирается по её настройкам, по одному */
  wave: boolean;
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
  playList(ids: string[], start?: number, wave?: boolean): Promise<void>;
  /** Включить «Мою волну» с нового трека. */
  startWave(): Promise<void>;
  /** Настройки волны поменялись — выбрать следующий трек заново. */
  retuneWave(): void;
  /** join — если трек уже играет, но из другого списка: музыка идёт дальше, а очередь становится этим списком. */
  playId(id: string, context?: string[], join?: boolean): Promise<void>;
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
  /** Включить трек сразу, сохранив очередь (он встаёт после текущего). */
  playNow(id: string): Promise<void>;
  cycleRepeat(): void;
  toggleShuffle(): void;
  setVolume(v: number): void;
  toggleMute(): void;
  /** Вернуть очередь и позицию, на которой остановились в прошлый раз (без автозапуска). */
  restore(): Promise<void>;
  /** Убрать из очереди треки, которых больше нет в библиотеке. */
  prune(): void;
  /** Остановить всё и очистить очередь (смена библиотеки). */
  reset(): void;
}

interface SavedSession {
  queue: string[];
  index: number;
  time: number;
  repeat: Repeat;
  shuffle: boolean;
  unshuffled: string[] | null;
  played?: { id: string; at: number }[];
  wave?: boolean;
}

const sessionKey = (kind: string | null = useLibrary.getState().kind) => `msc:session:${kind ?? "none"}`;
/** Из какой библиотеки взята очередь — сессию пишем под её ключ, а не под текущий (аудит B-02). */
let sessionKind: string | null = null;

/** Громкость в library.json пишем не на каждый шаг ползунка, а когда он замер (аудит B-06). */
let volTimer: ReturnType<typeof setTimeout> | null = null;
let volPending: number | null = null;
function flushVolume() {
  if (volTimer) clearTimeout(volTimer);
  volTimer = null;
  if (volPending == null) return;
  const v = volPending;
  volPending = null;
  useLibrary.getState().updateData((d) => {
    d.settings.volume = v;
  });
}

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Новый круг перемешанного списка: не начинаем с трека, который только что доиграл. */
function newRound(queue: string[], last: string | undefined): string[] {
  const ids = shuffled(queue);
  if (ids[0] === last) {
    const j = 1 + Math.floor(Math.random() * (ids.length - 1));
    [ids[0], ids[j]] = [ids[j], ids[0]];
  }
  return ids;
}

type Upcoming = Pick<PlayerState, "queue" | "index" | "repeat" | "shuffle" | "nextRound">;

/** Список кончится, а порядок следующего круга ещё не выбран? */
const needsRound = (s: Upcoming) => s.repeat === "all" && s.shuffle && s.queue.length > 2 && s.nextRound?.of !== s.queue;

/**
 * Что сыграет дальше: место и очередь, в которой оно (у нового круга очередь другая).
 * null — ещё не выбрано, это делает ensureNext().
 */
export function upNext(s: Upcoming, from = s.index): { index: number; queue: string[]; id: string } | null {
  if (from < s.queue.length - 1) return { index: from + 1, queue: s.queue, id: s.queue[from + 1] };
  if (s.repeat !== "all" || !s.queue.length || needsRound(s)) return null;
  const queue = s.shuffle && s.nextRound?.of === s.queue ? s.nextRound.ids : s.queue;
  return { index: 0, queue, id: queue[0] };
}

let gapTimer: ReturnType<typeof setTimeout> | null = null;
let loadToken = 0;
/** Идёт поиск файла трека (до engine.load) */
let resolvingToken = 0;
const pendingLoad = () => resolvingToken !== 0;
/** Какой трек сейчас загружен — при смене он уходит во временную историю */
let loadedId: string | null = null;
/** Куда уже едем, пока файл ищется: быстрые «далее/назад» считаем отсюда, а не от старого индекса */
let targetIndex: number | null = null;
/** С какого места продолжить после восстановления сессии (пока файл ещё не загружен) */
let resumeAt = 0;
/** Начался новый контекст — уходящий трек в историю этого прослушивания не пишем */
let freshContext = false;

/** Из какого списка запущена очередь (до «играть следующим», перестановок и перемешивания) */
let contextIds: string[] | null = null;
function fromContext(ids: string[], base: string[]): boolean {
  if (!contextIds) return sameContext(ids, base); // очередь восстановлена с прошлого раза
  const a = new Set(contextIds);
  return a.size === new Set(ids).size && ids.every((x) => a.has(x));
}

/** Тот же список, что играет сейчас (порядок и добавленные в конец случайные треки не важны)? */
function sameContext(ids: string[], base: string[]): boolean {
  if (!base.length || ids.length > base.length) return false;
  const a = new Set(ids);
  const b = base.slice(0, ids.length);
  return a.size === new Set(b).size && b.every((x) => a.has(x));
}

/** Для статистики: как запустили следующий трек и с какой страницы пошла очередь */
let startedHow: PlayHow = "pick";
let startedFrom: string | undefined;

/** Что в очередь поставила волна, а не пользователь */
const wavePicks = new Set<string>();

/** Трек сменился (обычной загрузкой или кроссфейдом): уходящий — во временную историю. */
function trackChanged(id: string, startAt = 0): PlayerState["played"] {
  const t = useLibrary.getState().byId[id];
  if (usePlayer.getState().wave) startedFrom = waveContext();
  if (t) playStarted(t, startedHow, startAt, startedFrom);
  startedHow = "pick";
  const prev = loadedId;
  const was = freshContext ? [] : usePlayer.getState().played;
  const played = !freshContext && prev && prev !== id ? [...was, { id: prev, at: Date.now() }].slice(-100) : was;
  freshContext = false;
  loadedId = id;
  resumeAt = 0;
  sessionKind = useLibrary.getState().kind;
  return played;
}

export const usePlayer = create<PlayerState>((set, get) => {
  /** Загрузить трек по индексу очереди и (по желанию) запустить. */
  const loadIndex = async (i: number, autoplay = true, startAt = 0, record = true) => {
    const id = get().queue[i];
    const t = useLibrary.getState().byId[id];
    if (!t) return;
    if (gapTimer) clearTimeout(gapTimer);
    const token = ++loadToken;
    targetIndex = i;
    if (autoplay) {
      resolvingToken = token;
      set({ buffering: true });
    }
    const url = await getAudioUrl(t).catch(() => null);
    if (resolvingToken === token) resolvingToken = 0;
    if (token !== loadToken) return;
    targetIndex = null;
    if (!url) {
      set({ buffering: false });
      syncStatus();
      toast("Файл трека не найден");
      return;
    }
    // Пока искали файл, очередь могли переставить.
    const q = get().queue;
    const at = q[i] === id ? i : q.indexOf(id);
    if (at < 0) {
      set({ buffering: false });
      return syncStatus();
    }
    set({ index: at, time: startAt, duration: t.duration ?? 0, gapUntil: 0, played: trackChanged(id, startAt) });
    engine.load(url, startAt);
    syncStatus();
    // Экран блокировки и заголовок вкладки — сразу, не дожидаясь звука (в облаке он может идти долго).
    updateMediaSession(id);
    if (autoplay) await engine.play();
    if (record) addToHistory(id);
  };

  /** Очередь кончается — выбрать, что дальше: новый круг или случайный трек из библиотеки. */
  const prepareNext = () => {
    const s = get();
    const from = targetIndex ?? s.index;
    if (upNext(s, from)) return;
    if (needsRound(s)) return set({ nextRound: { of: s.queue, ids: newRound(s.queue, s.queue[from]) } });
    // список доиграл — дальше похожее на него; волна — по своим настройкам
    const id = waveNext(s.queue.slice(0, from + 1), s.wave);
    if (!id) return;
    wavePicks.add(id);
    set({ queue: [...s.queue, id] });
  };

  return {
    queue: [],
    index: -1,
    unshuffled: null,
    nextRound: null,
    wave: false,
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

    async playList(ids, start = 0, wave = false) {
      if (!ids.length) return;
      set({ wave });
      const { unshuffled, queue: was } = get();
      if (!sameContext(ids, unshuffled ?? was)) freshContext = true;
      contextIds = ids;
      startedHow = "pick";
      startedFrom = location.pathname + location.search;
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

    async startWave() {
      const s = get();
      const id = waveNext(s.queue.slice(0, s.index + 1));
      if (!id) return;
      if (s.repeat !== "off") set({ repeat: "off" }); // иначе волна кружила бы по уже сыгранному
      wavePicks.clear();
      await get().playList([id], 0, true);
    },
    retuneWave() {
      const { wave, queue, index } = get();
      if (!wave || index < 0) return;
      const at = targetIndex ?? index;
      const kept = queue.filter((id, i) => i <= at || !wavePicks.has(id));
      if (kept.length !== queue.length) set({ queue: kept });
      get().ensureNext();
    },

    async playId(id, context, join = false) {
      const cur = get().currentId();
      if (cur === id) {
        const s = get();
        if (!join || !context?.length || fromContext(context, s.unshuffled ?? s.queue)) return s.toggle();
        const at = Math.max(0, context.indexOf(id));
        // Трек уже доиграл или едем к другому — просто запускаем этот список с него.
        if (targetIndex != null || s.gapUntil > Date.now() || engine.el?.ended) return s.playList(context, at);
        contextIds = context;
        startedFrom = location.pathname + location.search;
        set({ wave: false });
        set(
          s.shuffle
            ? { queue: [id, ...shuffled(context.filter((_, i) => i !== at))], index: 0, unshuffled: context, played: [] }
            : { queue: context, index: at, unshuffled: null, played: [] },
        );
        if (!s.playing) s.play();
        toast("Дальше играет этот список");
        return;
      }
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
        void get().startWave();
        return;
      }
      if (!engine.el?.src) {
        loadIndex(get().index, true, resumeAt);
        return;
      }
      // Трек доиграл и остановился (пауза между треками) — дальше следующий, а не этот же сначала.
      if (engine.el.ended && get().repeat !== "one") {
        void get().next(true);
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
      if (get().index < 0 && targetIndex == null) return get().startWave();
      prepareNext();
      const s = get();
      const n = upNext(s, targetIndex ?? s.index);
      if (!n) return;
      // Новый круг: пока файл ищется, текущим остаётся тот же трек, только на новом месте.
      if (n.queue !== s.queue) set({ queue: n.queue, index: n.queue.indexOf(s.queue[s.index]) });
      startedHow = auto ? "auto" : "next";
      return loadIndex(n.index);
    },

    ensureNext() {
      if (get().repeat !== "one" && get().index >= 0) prepareNext();
    },

    async prev() {
      startedHow = "prev";
      // уже едем к другому треку — следующее нажатие ещё на один назад
      if (targetIndex != null && targetIndex > 0) return loadIndex(targetIndex - 1);
      const { index, queue, repeat, shuffle } = get();
      if (targetIndex == null && (engine.currentTime > 3 || index < 0)) return get().seek(0);
      if (targetIndex == null && index > 0) return loadIndex(index - 1);
      // Первый трек: при «повторе всего» — на последний, иначе в начало.
      if (repeat !== "all" || queue.length < 2) return get().seek(0);
      // «Далее» с него вернёт сюда же, а не начнёт новый случайный круг.
      if (shuffle) set({ nextRound: { of: queue, ids: queue } });
      return loadIndex(queue.length - 1);
    },

    seek(t) {
      engine.seek(t);
      set({ time: Math.max(0, t) });
      pushPosition();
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
    async playNow(id) {
      const index = targetIndex ?? get().index;
      if (index < 0) return get().playList([id]);
      const q = [...get().queue];
      q.splice(index + 1, 0, id);
      set({ queue: q });
      await loadIndex(index + 1);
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
        // Аудит B-03: треки, добавленные во время перемешивания («следующим»,
        // «в конец», случайные), не теряем, а играющий остаётся текущим.
        const cur = queue[index];
        const base = unshuffled ?? queue;
        const inBase = new Set(base);
        const before = queue.slice(0, Math.max(0, index)).filter((id) => !inBase.has(id));
        const after = queue.slice(index + 1).filter((id) => !inBase.has(id));
        let back: string[];
        let ni: number;
        if (!cur) {
          back = [...base, ...before, ...after];
          ni = index;
        } else if (!inBase.has(cur)) {
          back = [...base, ...before, cur, ...after];
          ni = base.length + before.length;
        } else {
          const p = base.indexOf(cur);
          back = [...base.slice(0, p), ...before, cur, ...after, ...base.slice(p + 1)];
          ni = p + before.length;
        }
        set({ shuffle: false, unshuffled: null, queue: back, index: ni });
        toast("Перемешивание выключено", "shuffle");
      }
    },

    setVolume(v) {
      engine.setVolume(v);
      set({ volume: v, muted: false });
      engine.setMuted(false);
      volPending = v;
      if (volTimer) clearTimeout(volTimer);
      volTimer = setTimeout(flushVolume, 400);
    },

    prune() {
      // Аудит B-01: удалённый трек не должен застревать в очереди.
      const { queue, index, unshuffled, played, playing } = get();
      if (index < 0) return;
      const byId = useLibrary.getState().byId;
      const ok = (id: string) => !!byId[id];
      if (queue.every(ok) && (unshuffled ?? []).every(ok) && played.every((h) => ok(h.id))) return;
      const q = queue.filter(ok);
      const ni = queue.slice(0, index).filter(ok).length;
      const patch = { queue: q, unshuffled: unshuffled?.filter(ok) ?? null, played: played.filter((h) => ok(h.id)) };
      if (ok(queue[index])) return set({ ...patch, index: ni });
      // Удалили то, что играет: переходим к следующему по очереди.
      if (!q.length) return get().reset();
      const i = Math.min(ni, q.length - 1);
      loadedId = null;
      set({ ...patch, index: i });
      void loadIndex(i, playing, 0, playing);
    },

    reset() {
      saveSession();
      // Библиотека уже сменилась — недописанную громкость в чужую не пишем.
      if (volTimer) clearTimeout(volTimer);
      volTimer = null;
      volPending = null;
      if (gapTimer) clearTimeout(gapTimer);
      gapTimer = null;
      ++loadToken;
      resolvingToken = 0;
      contextIds = null;
      loadedId = null;
      targetIndex = null;
      resumeAt = 0;
      sessionKind = null;
      engine.stop();
      playEnded("stop");
      startedFrom = undefined;
      wavePicks.clear();
      set({ queue: [], index: -1, unshuffled: null, wave: false, played: [], time: 0, duration: 0, playing: false, buffering: false, gapUntil: 0 });
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = "none";
      }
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
      if (!byId[cur]) return;
      // не indexOf: трек может стоять в очереди дважды
      const index = saved.queue.slice(0, saved.index).filter((id) => byId[id]).length;
      // индекс — сразу вместе с очередью: «Играть» до загрузки файла продолжит её, а не всю библиотеку
      set({
        queue,
        index,
        repeat: saved.repeat ?? "off",
        shuffle: !!saved.shuffle,
        unshuffled: saved.unshuffled?.filter((id) => byId[id]) ?? null,
        played: (saved.played ?? []).filter((h) => byId[h.id]),
        wave: !!saved.wave,
      });
      if (saved.wave) queue.slice(index + 1).forEach((id) => wavePicks.add(id));
      loadedId = null;
      freshContext = false;
      const dur = byId[cur].duration ?? 0;
      const at = Math.max(0, saved.time || 0);
      resumeAt = dur && at > dur - 3 ? 0 : at;
      startedHow = "resume";
      await loadIndex(index, false, resumeAt, false);
    },
  };
});

function saveSession() {
  const s = usePlayer.getState();
  if (s.index < 0 || !sessionKind) return;
  const data: SavedSession = {
    queue: s.queue,
    index: s.index,
    time: Math.round(engine.currentTime * 10) / 10,
    repeat: s.repeat,
    shuffle: s.shuffle,
    unshuffled: s.unshuffled,
    played: s.played,
    wave: s.wave,
  };
  try {
    localStorage.setItem(sessionKey(sessionKind), JSON.stringify(data));
  } catch {}
}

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

/** Позиция на экране блокировки: с настоящей скоростью, и на паузе тоже. */
function pushPosition() {
  const duration = engine.duration;
  if (!("mediaSession" in navigator) || !duration) return;
  try {
    navigator.mediaSession.setPositionState({ duration, position: Math.min(engine.currentTime, duration), playbackRate: engine.playbackRate });
  } catch {}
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
  engine.on("duration", () => {
    if (!engine.duration) return;
    P.setState({ duration: engine.duration });
    pushPosition();
  });
  engine.on("error", () => {
    syncStatus();
    toast(navigator.onLine === false ? "Нет интернета — трек не загрузился" : "Браузер не смог воспроизвести этот файл");
  });
  engine.on("blocked", () => toast("Браузер не дал включить звук сам — нажмите «Играть»", "play"));
  engine.on("ended", () => {
    playTick(engine.currentTime, false, engine.playbackRate, engine.duration);
    playEnded("done");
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
    // Доиграл и пошёл снова (повтор одного) — это новое прослушивание.
    const cur = s.queue[s.index];
    if (engine.sounding && !playLogged() && cur === loadedId) {
      const tr = useLibrary.getState().byId[cur];
      if (tr) playStarted(tr, "repeat", t < 2 ? 0 : t, startedFrom);
    }
    playTick(t, engine.sounding, engine.playbackRate, engine.duration);
    if (++tick % 12 === 0 && !engine.paused) saveSession(); // раз в 3 с
    if (tick % 4 === 0) maybePreload(); // раз в секунду
    if (Math.abs(t - s.time) > 0.05) P.setState({ time: t });
    const dur = engine.duration;
    const cf = useLibrary.getState().data.settings.crossfadeSeconds;
    if (cf > 0 && dur > cf * 2 && !engine.paused && !engine.isCrossfading && s.repeat !== "one" && dur - t <= cf) {
      startCrossfade(cf);
    }
    if (!engine.paused) pushPosition();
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
  if (crossfadeStarting || targetIndex != null) return;
  const P = usePlayer;
  P.getState().ensureNext();
  const { index } = P.getState();
  const id = upNext(P.getState())?.id;
  const t = id ? useLibrary.getState().byId[id] : null;
  if (!t || !id) return;
  const token = loadToken;
  crossfadeStarting = true;
  const url = await getAudioUrl(t).catch(() => null);
  crossfadeStarting = false;
  // Пока искали файл, могли нажать паузу, перемотать, сменить трек или очередь.
  const now = P.getState();
  if (!url || token !== loadToken || engine.paused || engine.duration - engine.currentTime > seconds + 0.5) return;
  const n = upNext(now);
  if (now.index !== index || n?.id !== id) return;
  playEnded("done");
  startedHow = "auto";
  engine.crossfadeTo(url, seconds);
  P.setState({ queue: n.queue, index: n.index, time: 0, duration: t.duration ?? 0, played: trackChanged(id) });
  addToHistory(id);
  updateMediaSession(id);
}

/** Трек заиграл — он первый в истории прослушиваний. */
function addToHistory(id: string) {
  useLibrary.getState().updateData((d) => {
    d.history = [{ id, at: Date.now() }, ...d.history.filter((h) => h.id !== id)].slice(0, 300);
  });
}

async function updateMediaSession(id: string) {
  if (!("mediaSession" in navigator)) return;
  const t = useLibrary.getState().byId[id];
  if (!t) return;
  const cover = await getCoverUrl(t).catch(() => null);
  if (usePlayer.getState().currentId() !== id) return; // уже играет другой
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album ?? "",
    artwork: cover ? [{ src: cover, sizes: "512x512" }] : [],
  });
  document.title = `${t.title} — ${t.artist}`;
}
