// Картинка итогов года для друзей: 1080×1920, рисуется в браузере и никуда не отправляется.
import { LIRA_MARK } from "../theme/brand";
import { formatTime, nPlays, nTimes, type YearStats } from "./year";

const W = 1080;
const H = 1920;
const PAD = 88;

async function loadCover(url: string | null): Promise<ImageBitmap | null> {
  if (!url) return null;
  try {
    // через fetch: картинка с другого адреса испортила бы холст, и его нельзя было бы сохранить
    const r = await fetch(url);
    return r.ok ? await createImageBitmap(await r.blob()) : null;
  } catch {
    return null;
  }
}

export async function drawYear(y: YearStats, coverUrl: string | null, colors: string[], demo = false): Promise<Blob> {
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const c = cv.getContext("2d")!;
  const cover = await loadCover(coverUrl);
  const font = (size: number, weight: number) => `${weight} ${size}px Manrope, system-ui, sans-serif`;
  await Promise.all([600, 700].map((w) => document.fonts.load(font(40, w), "Лира 2027")));

  // фон — цвета обложки главного трека, книзу темнее: на нём текст
  c.fillStyle = "#0a0a10";
  c.fillRect(0, 0, W, H);
  const spots: [number, number, number][] = [
    [0.15, 0.12, 900],
    [0.95, 0.28, 820],
    [0.35, 0.5, 760],
  ];
  spots.forEach(([x, yy, r], i) => {
    const hex = colors[i % colors.length].slice(0, 7);
    const g = c.createRadialGradient(W * x, H * yy, 0, W * x, H * yy, r);
    g.addColorStop(0, `${hex}cc`);
    g.addColorStop(1, `${hex}00`);
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  });
  const dark = c.createLinearGradient(0, 0, 0, H);
  dark.addColorStop(0, "rgba(8,8,13,.35)");
  dark.addColorStop(0.55, "rgba(8,8,13,.78)");
  dark.addColorStop(1, "rgba(8,8,13,.94)");
  c.fillStyle = dark;
  c.fillRect(0, 0, W, H);

  const fit = (s: string, max: number) => {
    if (c.measureText(s).width <= max) return s;
    let t = s;
    while (t && c.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };
  const text = (s: string, x: number, yy: number, size: number, weight = 700, alpha = 1, max = W - PAD - x) => {
    c.font = font(size, weight);
    c.fillStyle = `rgba(255,255,255,${alpha})`;
    c.fillText(fit(s, max), x, yy);
  };

  text(`Мой ${y.year} в музыке`, PAD, 168, 64);
  const top = y.tracks[0];
  const size = 520;
  c.save();
  c.beginPath();
  c.roundRect(PAD, 232, size, size, 36);
  c.clip();
  if (cover) {
    const side = Math.min(cover.width, cover.height);
    c.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, PAD, 232, size, size);
  } else {
    c.fillStyle = "rgba(255,255,255,.12)";
    c.fillRect(PAD, 232, size, size);
  }
  c.restore();
  text("Трек года", PAD, 828, 32, 600, 0.7);
  text(top.title, PAD, 894, 56);
  text(`${nTimes(top.plays)} · ${top.artist}`, PAD, 946, 34, 600, 0.75);

  text(formatTime(y.sec), PAD, 1108, 104);
  text(`${nPlays(y.plays)} · в среднем ${formatTime(y.avgSec)} в месяц`, PAD, 1164, 34, 600, 0.75);

  const col = (title: string, rows: string[], x: number) => {
    const max = (W - PAD * 2 - 48) / 2;
    text(title, x, 1288, 32, 600, 0.7, max);
    rows.slice(0, 5).forEach((r, i) => {
      text(String(i + 1), x, 1356 + i * 64, 36, 700, 0.55);
      text(r, x + 48, 1356 + i * 64, 36, 700, 1, max - 48);
    });
  };
  col("Треки", y.tracks.map((t) => t.title), PAD);
  col("Исполнители", y.artists.map((a) => a.name), W / 2 + 24);

  // знак и имя приложения
  c.save();
  c.translate(PAD - 14, 1742);
  c.scale(0.72, 0.72);
  c.fillStyle = "#fff";
  c.fill(new Path2D(LIRA_MARK));
  c.restore();
  text(demo ? "Лира · пример на выдуманных данных" : "Лира", PAD + 60, 1792, 38);

  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("картинка не собралась"))), "image/png"));
}
