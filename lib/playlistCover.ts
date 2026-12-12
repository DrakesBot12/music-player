// Обложка плейлиста хранится прямо в его данных — маленькой картинкой (data:), а не ссылкой:
// так она видна без интернета и переезжает вместе с библиотекой.
import type { Playlist } from "./types";

const SIDE = 480;

/** Любая картинка → квадрат из середины, ~20–40 КБ. */
export async function shrinkCover(blob: Blob): Promise<string> {
  const bmp = await createImageBitmap(blob);
  try {
    const side = Math.min(bmp.width, bmp.height);
    const out = Math.min(SIDE, side);
    const c = document.createElement("canvas");
    c.width = c.height = out;
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
    // Safari не умеет webp и молча отдаёт огромный png — тогда берём jpeg
    const webp = c.toDataURL("image/webp", 0.82);
    if (webp.startsWith("data:image/webp")) return webp;
    g.globalCompositeOperation = "destination-over";
    g.fillStyle = "#16161d";
    g.fillRect(0, 0, out, out);
    return c.toDataURL("image/jpeg", 0.85);
  } finally {
    bmp.close();
  }
}

/** Ссылка на обложку из ЯМ → картинка. Не вышло — остаётся ссылка. */
export async function keepCover(url: string): Promise<string> {
  try {
    const res = await fetch(url.replace(/\/400x400(?=$|\?)/, "/600x600"));
    if (!res.ok) throw new Error(String(res.status));
    return await shrinkCover(await res.blob());
  } catch (e) {
    console.warn("Обложка плейлиста осталась ссылкой", e);
    return url;
  }
}

/** Обложку-ссылку сохранить картинкой, если за это время её не сменили. */
export async function saveLinkedCover(link: string, patch: (fn: (p: Playlist) => void) => void) {
  const cover = await keepCover(link);
  if (cover === link) return;
  patch((p) => {
    if (p.cover !== link) return;
    p.coverYm = link;
    p.cover = cover;
  });
}

/** Поменять обложку; null — убрать свою, тогда видна обложка первого трека. Та, что пришла из ЯМ, запоминается. */
export function setPlaylistCover(p: Playlist, cover: string | null) {
  if (p.cover?.startsWith("http") && !p.coverYm) p.coverYm = p.cover;
  if (cover) p.cover = cover;
  else delete p.cover;
}
