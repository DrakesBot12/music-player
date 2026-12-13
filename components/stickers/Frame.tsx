import { stickerSize, stickerZoom, type Sticker } from "@/lib/stickers";
import { Icon } from "../ui/Icon";
import s from "./stickerEditor.module.css";
import type { View } from "./kit";

/** Рамка с ручками вокруг выбранной наклейки; w, h — размер кассеты на экране, room — место под редактор */
export function Frame({ item, w, h, view, room }: { item: Sticker; w: number; h: number; view: View; room: { w: number; h: number } }) {
  const size = stickerSize(item);
  const z = stickerZoom(item, w, h);
  // ручка поворота ушла за край экрана — переносим её на другую сторону
  const up = (size.h * z) / 2 + 52;
  const a = (item.turn * Math.PI) / 180;
  const [x, y] = [item.x * w + view.x + Math.sin(a) * up, item.y * h + view.y - Math.cos(a) * up];
  const low = x < (w - room.w) / 2 || x > (w + room.w) / 2 || y < (h - room.h) / 2 || y > (h + room.h) / 2;
  return (
    <div
      className={s.frame}
      data-item={item.id}
      style={{
        width: Math.max(44, size.w * z + 12),
        height: Math.max(44, size.h * z + 12),
        transform: `translate(${item.x * w}px, ${item.y * h}px) translate(-50%, -50%) rotate(${item.turn}deg)`,
      }}
    >
      <span data-grip="turn" className={s.turn} data-low={low ? "" : undefined} title="Повернуть">
        <Icon name="rotate" size={16} />
      </span>
      {["left", "right", "top", "bottom"].map((x) => (
        <i key={x} data-grip={x} className={s.pull} title="Растянуть" />
      ))}
      {["tl", "tr", "bl", "br"].map((x) => (
        <i key={x} data-grip="size" data-at={x} className={s.grip} />
      ))}
    </div>
  );
}
