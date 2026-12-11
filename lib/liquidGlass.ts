// «Жидкое стекло»: карта преломления для одной стеклянной плашки.
// Модель — как у линзы со скруглённой кромкой (идея из ybouane/liquidglass, MIT): у края
// стекло — четверть круга (фаска), свет преломляется по закону Снеллиуса (n = 1,5) и
// «затягивает» фон внутрь. Блики — как в библиотеке (отсвет Френеля по фаске и тонкая
// кромка, ярче сверху), только слабее. Карты рисуются один раз на размер и скругление
// и идут в SVG-фильтр backdrop-filter.

export interface LensMaps {
  /** PNG: R/G — смещение по x/y (128 — на месте) */
  disp: string;
  /** Наибольшее смещение фона у самого края, px (scale для feDisplacementMap) */
  scale: number;
  /** PNG: белый с прозрачностью — отсвет по фаске и кромка */
  spec: string;
  /** PNG: непрозрачность «чёткого» слоя — 1 у самого края, к концу фаски сходит на нет (дальше — матовое) */
  mask: string;
}

/** Насколько слабее бликов библиотеки (у неё — 1) */
const GLOSS = 0.6;

const N = 1.5;
/** Отклонение луча у самого края (угол падения 90°) — для нормировки */
const MAX_BEND = Math.tan(Math.PI / 2 - Math.asin(1 / N));

export function lensMaps(w: number, h: number, radius: number): LensMaps {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  // ширина фаски: по скруглению, но не больше половины плашки
  const z = Math.max(8, Math.min(30, r * 1.1, Math.min(w, h) / 2));
  // карты меньше самой плашки — фильтр растянет их, на плавных переходах это не видно
  const k = Math.max(0.5, Math.min(1, 640 / Math.max(w, h)));
  const cw = Math.max(2, Math.round(w * k));
  const ch = Math.max(2, Math.round(h * k));
  const disp = new ImageData(cw, ch);
  const D = disp.data;
  const spec = new ImageData(cw, ch);
  const S = spec.data;
  const mask = new ImageData(cw, ch);
  const M = mask.data;
  const hx = w / 2 - r;
  const hy = h / 2 - r;

  for (let j = 0; j < ch; j++) {
    const py = ((j + 0.5) / ch) * h - h / 2;
    for (let i = 0; i < cw; i++) {
      const px = ((i + 0.5) / cw) * w - w / 2;
      const o = (j * cw + i) * 4;
      const qx = Math.abs(px) - hx;
      const qy = Math.abs(py) - hy;
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      // расстояние до края внутрь (знаковое поле скруглённого прямоугольника)
      const d = -(Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r);
      D[o + 2] = 128;
      D[o + 3] = 255;
      M[o] = M[o + 1] = M[o + 2] = 255;
      // чёткая кромка: плавно уходит в матовую середину (ease-out, без ступеньки)
      M[o + 3] = d <= 0 ? 255 : d >= z ? 0 : Math.round(Math.pow(1 - d / z, 1.6) * 255);
      if (d <= 0 || d >= z) {
        D[o] = 128;
        D[o + 1] = 128;
        continue;
      }
      // направление наружу, по нормали к краю
      let dx: number;
      let dy: number;
      if (qx > 0 && qy > 0) {
        const l = Math.hypot(qx, qy) || 1;
        dx = (qx / l) * Math.sign(px);
        dy = (qy / l) * Math.sign(py);
      } else if (qx > qy) {
        dx = Math.sign(px);
        dy = 0;
      } else {
        dx = 0;
        dy = Math.sign(py);
      }
      // фаска — четверть круга: наклон поверхности и преломление
      const t = Math.max(0.35, d);
      const slope = (z - t) / Math.sqrt(t * (2 * z - t));
      const th = Math.atan(slope);
      const bend = Math.min(1, Math.tan(th - Math.asin(Math.sin(th) / N)) / MAX_BEND);
      // фон берётся ближе к середине: R < 128 у правого края — смотрим левее
      D[o] = Math.round(128 - dx * bend * 127);
      D[o + 1] = Math.round(128 - dy * bend * 127);

      // блики, как у библиотеки: Френель pow(1 − |N.z|, 4) · 0,2 и кромка 1,5 px (сверху ярче)
      const nz = 1 / Math.hypot(slope, 1);
      const fres = Math.pow(1 - nz, 4) * 0.2;
      const stroke = d < 1.5 ? 0.05 * 0.55 * (0.55 + 0.45 * Math.max(0, -dy)) * 6 : 0;
      S[o] = S[o + 1] = S[o + 2] = 255;
      S[o + 3] = Math.round(Math.min(1, (fres + stroke) * GLOSS) * 255);
    }
  }

  const toUrl = (img: ImageData) => {
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    c.getContext("2d")!.putImageData(img, 0, 0);
    return c.toDataURL("image/png");
  };
  return { disp: toUrl(disp), spec: toUrl(spec), mask: toUrl(mask), scale: Math.round(Math.min(40, z * 1.15)) };
}
