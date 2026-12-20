export type Sort = "added" | "title" | "artist";

/** Порядок треков: подпись в списке и короткая — на кнопке телефона */
export const SORTS: Record<Sort, { long: string; short: string }> = {
  added: { long: "Сначала новые", short: "Новые" },
  title: { long: "По названию", short: "А–Я" },
  artist: { long: "По исполнителю", short: "Артисты" },
};
