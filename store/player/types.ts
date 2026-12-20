"use client";
// Состояние плеера.

export type Repeat = "off" | "all" | "one";

export interface PlayerState {
  queue: string[];
  index: number;
  /** Порядок до перемешивания — чтобы вернуть его */
  unshuffled: string[] | null;
  /** Порядок следующего круга при «повторе всего» с перемешиванием; годится, пока очередь — та самая of */
  nextRound: { of: string[]; ids: string[] } | null;
  /** Играет «Моя волна»: следующий трек подбирается по её настройкам, по одному */
  wave: boolean;
  /** Откуда включили музыку: адрес страницы или готовая подпись */
  from: string | null;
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
  playList(ids: string[], start?: number, wave?: boolean, from?: string | null): Promise<void>;
  /** Включить «Мою волну» с нового трека. */
  startWave(): Promise<void>;
  /** Настройки волны поменялись — выбрать следующий трек заново. */
  retuneWave(): void;
  /** join — если трек уже играет, но из другого списка: музыка идёт дальше, а очередь становится этим списком. */
  playId(id: string, context?: string[], join?: boolean, from?: string | null): Promise<void>;
  toggle(): void;
  play(): void;
  pause(): void;
  next(auto?: boolean): Promise<void>;
  /** Очередь кончается — заранее выбрать случайный следующий трек (чтобы его можно было показать). */
  ensureNext(): void;
  /** now — сразу предыдущий трек, даже если этот играет давно */
  prev(now?: boolean): Promise<void>;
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

export interface SavedSession {
  queue: string[];
  index: number;
  time: number;
  repeat: Repeat;
  shuffle: boolean;
  unshuffled: string[] | null;
  played?: { id: string; at: number }[];
  wave?: boolean;
  from?: string | null;
}
