"use client";
import { create } from "zustand";
import { engine } from "@/lib/audio/engine";
import { getAudioUrl, getCoverUrl, useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { waveContext, waveNext } from "@/store/wave";
import { playEnded, playStarted } from "@/lib/stats/play";
import { type PlayerState, type Repeat, type SavedSession } from "./types";
import { pendingLoad, run } from "./run";
import { fromContext, needsRound, newRound, sameContext, shuffled, upNext } from "./queue";

const sessionKey = (kind: string | null = useLibrary.getState().kind) => `msc:session:${kind ?? "none"}`;
/** Из какой библиотеки взята очередь — сессию пишем под её ключ, а не под текущий (аудит B-02). */
let sessionKind: string | null = null;

/** Громкость в library.json пишем не на каждый шаг ползунка, а когда он замер (аудит B-06). */
let volTimer: ReturnType<typeof setTimeout> | null = null;
let volPending: number | null = null;
export function flushVolume() {
  if (volTimer) clearTimeout(volTimer);
  volTimer = null;
  if (volPending == null) return;
  const v = volPending;
  volPending = null;
  useLibrary.getState().updateData((d) => {
    d.settings.volume = v;
  });
}

/** Трек сменился (обычной загрузкой или кроссфейдом): уходящий — во временную историю. */
export function trackChanged(id: string, startAt = 0): PlayerState["played"] {
  const t = useLibrary.getState().byId[id];
  if (usePlayer.getState().wave) run.startedFrom = waveContext();
  if (t) playStarted(t, run.startedHow, startAt, run.startedFrom);
  run.startedHow = "pick";
  const prev = run.loadedId;
  const was = run.freshContext ? [] : usePlayer.getState().played;
  const played = !run.freshContext && prev && prev !== id ? [...was, { id: prev, at: Date.now() }].slice(-100) : was;
  run.freshContext = false;
  run.loadedId = id;
  run.resumeAt = 0;
  sessionKind = useLibrary.getState().kind;
  return played;
}

/**
 * Трек не заиграл. Если его включали, идём к следующему: одна испорченная песня не должна останавливать музыку.
 * Три подряд — значит, дело не в песне, останавливаемся. true — переходим дальше.
 */
export function brokenSkip(title: string, why: string) {
  // список кончился — дальше, как обычно, похожие песни
  if (run.wanted) usePlayer.getState().ensureNext();
  const go = run.wanted && ++run.broken <= 3 && !!upNext(usePlayer.getState());
  toast(`«${title}» не играет: ${why}${go ? ". Включаю следующую" : ""}`, undefined, 7000);
  return go;
}

export const usePlayer = create<PlayerState>((set, get) => {
  /** Загрузить трек по индексу очереди и (по желанию) запустить. */
  const loadIndex = async (i: number, autoplay = true, startAt = 0, record = true) => {
    const id = get().queue[i];
    const t = useLibrary.getState().byId[id];
    if (!t) return;
    if (run.gapTimer) clearTimeout(run.gapTimer);
    const token = ++run.loadToken;
    run.targetIndex = i;
    if (autoplay) {
      run.resolvingToken = token;
      set({ buffering: true });
    }
    const url = await getAudioUrl(t).catch(() => null);
    if (run.resolvingToken === token) run.resolvingToken = 0;
    if (token !== run.loadToken) return;
    run.targetIndex = null;
    if (!url) {
      set({ buffering: false });
      syncStatus();
      const q = get().queue;
      const at = q[i] === id ? i : q.indexOf(id);
      run.wanted = autoplay;
      if (at >= 0) {
        // встаём на неё, чтобы следующей стала песня после неё; не вышло — остаёмся где были
        const was = get().index;
        set({ index: at });
        if (brokenSkip(t.title, "файла нет на месте")) void get().next();
        else set({ index: was });
      }
      return;
    }
    run.wanted = autoplay;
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
    const from = run.targetIndex ?? s.index;
    if (upNext(s, from)) return;
    if (needsRound(s)) return set({ nextRound: { of: s.queue, ids: newRound(s.queue, s.queue[from]) } });
    // список доиграл — дальше похожее на него; волна — по своим настройкам
    const id = waveNext(s.queue.slice(0, from + 1), s.wave);
    if (!id) return;
    run.wavePicks.add(id);
    set({ queue: [...s.queue, id] });
  };

  return {
    queue: [],
    index: -1,
    unshuffled: null,
    nextRound: null,
    wave: false,
    from: null,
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

    async playList(ids, start = 0, wave = false, from = location.pathname + location.search) {
      if (!ids.length) return;
      run.broken = 0;
      set({ wave, from });
      const { unshuffled, queue: was } = get();
      if (!sameContext(ids, unshuffled ?? was)) run.freshContext = true;
      run.contextIds = ids;
      run.startedHow = "pick";
      run.startedFrom = location.pathname + location.search;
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
      run.wavePicks.clear();
      await get().playList([id], 0, true);
    },
    retuneWave() {
      const { wave, queue, index } = get();
      if (!wave || index < 0) return;
      const at = run.targetIndex ?? index;
      const kept = queue.filter((id, i) => i <= at || !run.wavePicks.has(id));
      if (kept.length !== queue.length) set({ queue: kept });
      get().ensureNext();
    },

    async playId(id, context, join = false, from = location.pathname + location.search) {
      const cur = get().currentId();
      if (cur === id) {
        const s = get();
        if (!join || !context?.length || fromContext(context, s.unshuffled ?? s.queue)) return s.toggle();
        const at = Math.max(0, context.indexOf(id));
        // Трек уже доиграл или едем к другому — просто запускаем этот список с него.
        if (run.targetIndex != null || s.gapUntil > Date.now() || engine.el?.ended) return s.playList(context, at, false, from);
        run.contextIds = context;
        run.startedFrom = location.pathname + location.search;
        set({ wave: false, from });
        set(
          s.shuffle
            ? { queue: [id, ...shuffled(context.filter((_, i) => i !== at))], index: 0, unshuffled: context, played: [] }
            : { queue: context, index: at, unshuffled: null, played: [] },
        );
        if (!s.playing) s.play();
        toast("Дальше играет этот список");
        return;
      }
      if (context?.length) return get().playList(context, Math.max(0, context.indexOf(id)), false, from);
      return get().playList([id], 0, false, null);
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
        loadIndex(get().index, true, run.resumeAt);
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
      if (run.gapTimer) {
        clearTimeout(run.gapTimer);
        run.gapTimer = null;
        set({ gapUntil: 0 });
      }
      run.resolvingToken = 0;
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
      if (get().index < 0 && run.targetIndex == null) return get().startWave();
      prepareNext();
      const s = get();
      const n = upNext(s, run.targetIndex ?? s.index);
      if (!n) return;
      // Новый круг: пока файл ищется, текущим остаётся тот же трек, только на новом месте.
      if (n.queue !== s.queue) set({ queue: n.queue, index: n.queue.indexOf(s.queue[s.index]) });
      run.startedHow = auto ? "auto" : "next";
      return loadIndex(n.index);
    },

    ensureNext() {
      if (get().repeat !== "one" && get().index >= 0) prepareNext();
    },

    async prev(now = false) {
      run.startedHow = "prev";
      // уже едем к другому треку — следующее нажатие ещё на один назад
      if (run.targetIndex != null && run.targetIndex > 0) return loadIndex(run.targetIndex - 1);
      const { index, queue, repeat, shuffle } = get();
      if (run.targetIndex == null && ((!now && engine.currentTime > 3) || index < 0)) return get().seek(0);
      if (run.targetIndex == null && index > 0) return loadIndex(index - 1);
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
      if (index < 0) return void get().playList([id], 0, false, null);
      const q = [...queue];
      q.splice(index + 1, 0, id);
      set({ queue: q });
      toast("Сыграет следующим");
    },
    enqueue(id) {
      if (get().index < 0) return void get().playList([id], 0, false, null);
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
      const index = run.targetIndex ?? get().index;
      if (index < 0) return get().playList([id], 0, false, null);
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
      run.loadedId = null;
      set({ ...patch, index: i });
      void loadIndex(i, playing, 0, playing);
    },

    reset() {
      saveSession();
      // Библиотека уже сменилась — недописанную громкость в чужую не пишем.
      if (volTimer) clearTimeout(volTimer);
      volTimer = null;
      volPending = null;
      if (run.gapTimer) clearTimeout(run.gapTimer);
      run.gapTimer = null;
      ++run.loadToken;
      run.resolvingToken = 0;
      run.contextIds = null;
      run.loadedId = null;
      run.targetIndex = null;
      run.resumeAt = 0;
      sessionKind = null;
      engine.stop();
      playEnded("stop");
      run.startedFrom = undefined;
      run.wavePicks.clear();
      set({ queue: [], index: -1, unshuffled: null, wave: false, from: null, played: [], time: 0, duration: 0, playing: false, buffering: false, gapUntil: 0 });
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
        from: typeof saved.from === "string" ? saved.from : null,
      });
      if (saved.wave) queue.slice(index + 1).forEach((id) => run.wavePicks.add(id));
      run.loadedId = null;
      run.freshContext = false;
      const dur = byId[cur].duration ?? 0;
      const at = Math.max(0, saved.time || 0);
      run.resumeAt = dur && at > dur - 3 ? 0 : at;
      run.startedHow = "resume";
      await loadIndex(index, false, run.resumeAt, false);
    },
  };
});

export function saveSession() {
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
    from: s.from,
  };
  try {
    localStorage.setItem(sessionKey(sessionKind), JSON.stringify(data));
  } catch {}
}

/** Позиция на экране блокировки: с настоящей скоростью, и на паузе тоже. */
export function pushPosition() {
  const duration = engine.duration;
  if (!("mediaSession" in navigator) || !duration) return;
  try {
    navigator.mediaSession.setPositionState({ duration, position: Math.min(engine.currentTime, duration), playbackRate: engine.playbackRate });
  } catch {}
}

/** Свести playing / buffering к тому, что на самом деле с <audio>. */
export function syncStatus() {
  const s = usePlayer.getState();
  const playing = engine.sounding || s.gapUntil > Date.now();
  const buffering = engine.buffering || (s.buffering && engine.paused && !engine.failed && pendingLoad());
  if (playing !== s.playing || buffering !== s.buffering) usePlayer.setState({ playing, buffering });
  if ("mediaSession" in navigator && s.index >= 0) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
}

/** Трек заиграл — он первый в истории прослушиваний. */
export function addToHistory(id: string) {
  useLibrary.getState().updateData((d) => {
    d.history = [{ id, at: Date.now() }, ...d.history.filter((h) => h.id !== id)].slice(0, 300);
  });
}

export async function updateMediaSession(id: string) {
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
