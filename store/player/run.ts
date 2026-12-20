"use client";
import type { PlayHow } from "@/lib/stats/events";

/** Что происходит прямо сейчас: интерфейсу это не нужно, поэтому лежит не в состоянии */
export const run = {
  gapTimer: null as ReturnType<typeof setTimeout> | null,
  loadToken: 0,
  /** Идёт поиск файла трека (до engine.load) */
  resolvingToken: 0,
  /** Какой трек сейчас загружен — при смене он уходит во временную историю */
  loadedId: null as string | null,
  /** Куда уже едем, пока файл ищется: быстрые «далее/назад» считаем отсюда, а не от старого индекса */
  targetIndex: null as number | null,
  /** С какого места продолжить после восстановления сессии (пока файл ещё не загружен) */
  resumeAt: 0,
  /** Начался новый контекст — уходящий трек в историю этого прослушивания не пишем */
  freshContext: false,
  /** Из какого списка запущена очередь (до «играть следующим», перестановок и перемешивания) */
  contextIds: null as string[] | null,
  /** Для статистики: как запустили следующий трек и с какой страницы пошла очередь */
  startedHow: "pick" as PlayHow,
  startedFrom: undefined as string | undefined,
  /** Что в очередь поставила волна, а не пользователь */
  wavePicks: new Set<string>(),
  /** Трек должен был заиграть (а не просто встать на место после запуска) */
  wanted: false,
  /** Сколько треков подряд не заиграло: дальше не перебираем всю очередь */
  broken: 0,
};
export const pendingLoad = () => run.resolvingToken !== 0;
