// Что лежит в журнале прослушиваний.

export interface Base {
  id: string;
  /** Чья библиотека: cloud, browser или disk:<номер папки> */
  lib: string;
  /** Когда, мс */
  at: number;
  /** Смещение местного времени от UTC, минуты (+180 — Москва): «ночью» должно остаться ночью и после переезда */
  tz: number;
  dev: "phone" | "pc";
}

/** Название и исполнитель — на момент события: удалённый трек останется в итогах с именем. */
export interface TrackRef {
  track: string;
  title: string;
  artist: string;
  album?: string;
}

/** Как трек попал в плеер: выбрали сами, сам пошёл следующим, кнопки, повтор, продолжение с прошлого раза */
export type PlayHow = "pick" | "auto" | "next" | "prev" | "repeat" | "resume";

export interface PlayEvent extends Base, TrackRef {
  e: "play";
  how: PlayHow;
  /** Сколько секунд звук шёл на самом деле: без пауз, перемоток и загрузки */
  sec: number;
  /** Длина трека, с */
  dur: number;
  /** С какого места начали и где остановились, с */
  from: number;
  pos: number;
  /** Доиграл, переключили или закрыли; пусто — ещё играет (или вкладку убили) */
  end?: "done" | "skip" | "stop";
  /** С какой страницы включили */
  src?: string;
  speed?: number;
}

export type ActionEvent = Base &
  (
    | ({ e: "add" | "delete" | "like" | "unlike" | "last" } & TrackRef)
    | { e: "playlist" | "playlist-delete" | "playlist-add" | "playlist-remove"; playlist: string; name: string; tracks: string[] }
  );

export type StatEvent = PlayEvent | ActionEvent;
export type NewAction = ActionEvent extends infer T ? (T extends ActionEvent ? Omit<T, keyof Base> : never) : never;
