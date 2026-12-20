"use client";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Track } from "@/lib/types";
import { MAX_IMAGES, MAX_STICKERS, stickerSize, type Deck, type Sticker } from "@/lib/stickers";
import { toast } from "@/store/ui";
import { Seg } from "../panels/controls";
import { useTrackPalette } from "../hooks";
import { Icon } from "../ui/Icon";
import { useFocusTrap } from "../ui/focusTrap";
import { Frame } from "./Frame";
import { Placed, StickerArt, StrokeArt, useBox } from "./Stickers";
import s from "./stickerEditor.module.css";
import { type Brush, CLOSEST, HEX, readImage, spot, uid, WIDTH } from "./kit";
import { Brushes, Colors, Emojis, Shapes, Texts, type Tab } from "./Tools";
import { useBackLayer } from "../ui/backLayers";
import { useEditorKeys } from "./useEditorKeys";
import { type Action, useGestures } from "./useGestures";
import { useItems } from "./useItems";
import { useView } from "./useView";

/** Размеры настоящей кассеты или пластинки: копия в редакторе такая же, чтобы наклейки легли туда же */
export interface EditorBox {
  w: number;
  h: number;
  /** Скругление: кассета — в пикселях, пластинка — круг */
  round: number | "50%";
  /** Где лежат кнопки плеера, от угла корпуса */
  buttons: { left: number; top: number; width: number; height: number; borderRadius: string }[];
}

// события из портала всплывают к родителю по React: без этого пластинка под редактором ловила бы мышь на скретч
const hush = (e: React.SyntheticEvent) => e.stopPropagation();
const quiet = { onPointerDown: hush, onPointerMove: hush, onPointerUp: hush, onPointerCancel: hush, onClick: hush };

/** Наклейки и рисунки: на весь экран; children — копия того, что украшают, в настоящем размере */
export function StickerEditor({ track, deck, box, onClose, children }: { track: Track; deck: Deck; box: EditorBox; onClose: () => void; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useFocusTrap(root);
  const palette = useTrackPalette(track);
  const own = useMemo(() => palette.filter((x) => HEX.test(x)), [palette]);
  const list = useItems(track.id, deck);
  const { items, commit, change, undo, redo } = list;
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("shapes");
  const [brush, setBrush] = useState<Brush>("pen");
  const [widths, setWidths] = useState(WIDTH);
  const [color, setColor] = useState(own[0] ?? "#ff3b30");
  const [text, setText] = useState("");

  const actRef = useRef<Action | null>(null);
  const { ref: stage, box: room } = useBox<HTMLDivElement>();
  const { fit, view, setView, zoomTo } = useView(stage, room, box, () => !!actRef.current);
  // приближение — это просто больший размер: линии остаются чёткими, а ручки прежними
  const zoom = fit * view.k;
  const [w, h] = [box.w * zoom, box.h * zoom];
  const unit = Math.sqrt(w * h) / 1000;
  const { shell, ring, live, shown, chosen, newDrawing, on } = useGestures({
    actRef,
    stage,
    list,
    sel,
    setSel,
    tab,
    setTab,
    brush,
    width: widths[brush],
    color,
    view,
    setView,
    canvas: { w, h, unit, zoom },
  });

  // ── добавить ──
  /** Приблизили — новая ложится туда, куда смотрят, и помельче */
  const place = () => {
    const p = spot();
    const to = (v: number, by: number, full: number) => Math.min(0.97, Math.max(0.03, 0.5 - by / full + (v - 0.5) / view.k));
    return view.k === 1 ? p : { ...p, x: to(p.x, view.x, w), y: to(p.y, view.y, h), scale: 1 / view.k };
  };
  const add = (x: Sticker[]) => {
    if (items.length + x.length > MAX_STICKERS) {
      toast(`Помещается ${MAX_STICKERS} наклеек`);
      return;
    }
    commit([...items, ...x]);
    setSel(x.length === 1 ? x[0].id : null);
  };
  const addImages = async (files: FileList | null) => {
    const all = [...(files ?? [])];
    const good = all.filter((x) => ["image/png", "image/jpeg", "image/webp"].includes(x.type));
    if (good.length < all.length) toast("Нужна картинка PNG или JPG");
    const left = MAX_IMAGES - items.filter((x) => x.kind === "image").length;
    if (good.length > left) toast(`Своих картинок помещается ${MAX_IMAGES}`);
    try {
      const got = await Promise.all(good.slice(0, Math.max(0, left)).map(readImage));
      if (got.length) add(got.map((x) => ({ ...place(), kind: "image", ...x, turn: 0 })));
    } catch {
      toast("Картинка не открылась");
    }
  };

  // ── с выбранной ──
  const move = (by: 1 | -1) => {
    const i = items.findIndex((x) => x.id === sel);
    const j = i + by;
    if (i < 0 || j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  };
  const copy = () => {
    if (chosen) add([{ ...chosen, id: uid(), x: chosen.x + 24 / box.w, y: chosen.y + 24 / box.h }]);
  };
  const remove = () => {
    if (!chosen) return;
    commit(items.filter((x) => x.id !== sel));
    setSel(null);
  };
  const paint = (next: string) => {
    setColor(next);
    if (!chosen || tab === "draw") return;
    if (chosen.kind === "draw") commit(change(chosen.id, { strokes: chosen.strokes.map((x) => ({ ...x, color: next })) }));
    else if ("color" in chosen) commit(change(chosen.id, { color: next }));
  };
  const pick = (t: Tab) => {
    setTab(t);
    newDrawing();
    if (t === "draw" || (t === "text" && chosen?.kind !== "text")) setSel(null);
  };

  useBackLayer(onClose);
  useEditorKeys({
    chosen: !!chosen,
    unselect: () => setSel(null),
    close: onClose,
    undo,
    redo,
    copy,
    remove,
    nudge: (x, y) => chosen && commit(change(chosen.id, { x: chosen.x + x / w, y: chosen.y + y / h })),
    zoomBy: (times) => zoomTo(times ? view.k * times : 1),
  });

  const tone = tab !== "draw" && chosen && "color" in chosen ? chosen.color : color;
  const tinted = tab === "draw" ? brush !== "eraser" : chosen ? chosen.kind !== "image" && chosen.kind !== "emoji" : tab === "text";

  return createPortal(
    <div ref={root} className={s.root} {...quiet} role="dialog" aria-modal="true" aria-label={deck === "vinyl" ? "Наклейки на пластинке" : "Наклейки на кассете"} tabIndex={-1}>
      <div className={s.top}>
        <button className={s.round} onClick={undo} disabled={!list.canUndo} title="Отменить (Ctrl+Z)">
          <Icon name="undo" />
        </button>
        <button className={s.round} onClick={redo} disabled={!list.canRedo} title="Вернуть (Ctrl+Shift+Z)">
          <Icon name="redo" />
        </button>
        {items.length > 0 && (
          <button
            className="btn small ghost"
            onClick={() => {
              commit([]);
              setSel(null);
            }}
          >
            Очистить
          </button>
        )}
        <span className={`ellipsis ${s.name}`}>{track.title}</span>
        <button className="btn primary" onClick={onClose}>
          Готово
        </button>
      </div>

      <div className={s.zoom}>
        <div>
          <button className={s.round} onClick={() => zoomTo(view.k / 1.5)} disabled={view.k === 1} title="Отдалить (Ctrl −)">
            <Icon name="minus" size={18} />
          </button>
          <button className={s.percent} onClick={() => zoomTo(1)} disabled={view.k === 1} title="Показать целиком (Ctrl 0)">
            {Math.round(view.k * 100)}%
          </button>
          <button className={s.round} onClick={() => zoomTo(view.k * 1.5)} disabled={view.k >= CLOSEST} title="Приблизить (Ctrl +)">
            <Icon name="plus" size={18} />
          </button>
        </div>
      </div>

      <div
        ref={stage}
        className={s.stage}
        data-draw={tab === "draw" ? "" : undefined}
        data-near={view.k > 1 ? "" : undefined}
        {...on}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void addImages(e.dataTransfer.files);
        }}
        data-own-drop
      >
        {zoom > 0 && (
          <div ref={shell} className={s.shell} style={{ width: w, height: h, transform: view.k > 1 ? `translate(${view.x}px, ${view.y}px)` : undefined }}>
            <div className={s.copy} style={{ width: box.w, height: box.h, transform: `scale(${zoom})` }} inert>
              {children}
            </div>
            <div className={s.art} style={{ borderRadius: typeof box.round === "number" ? box.round * zoom : box.round }}>
              <svg width={w} height={h}>
                {shown.map((x) => {
                  const b = stickerSize(x);
                  return (
                    <Placed key={x.id} item={x} w={w} h={h} data-item={x.id}>
                      {x.kind !== "draw" && <rect x={-b.w / 2} y={-b.h / 2} width={b.w} height={b.h} fill="transparent" />}
                      <StickerArt item={x} touch />
                    </Placed>
                  );
                })}
                {live && (
                  <g transform={`scale(${unit})`}>
                    <StrokeArt stroke={live} />
                  </g>
                )}
              </svg>
            </div>
            {box.buttons.map((x, i) => (
              <span key={i} className={s.ghost} style={{ left: x.left * zoom, top: x.top * zoom, width: x.width * zoom, height: x.height * zoom, borderRadius: x.borderRadius }} />
            ))}
            {chosen && room && tab !== "draw" && <Frame item={chosen} w={w} h={h} view={view} room={room} />}
            {tab === "draw" && <div ref={ring} className={s.ring} style={{ width: widths[brush] * unit, height: widths[brush] * unit }} />}
          </div>
        )}
      </div>

      <div className={s.tools}>
        {chosen && tab !== "draw" && (
          <div className={s.bar}>
            <button className={s.round} onClick={() => move(1)} disabled={items[items.length - 1]?.id === sel} title="На слой выше">
              <Icon name="up" size={18} />
            </button>
            <button className={s.round} onClick={() => move(-1)} disabled={items[0]?.id === sel} title="На слой ниже">
              <Icon name="down" size={18} />
            </button>
            <button className="btn small ghost" onClick={copy} title="Ещё одна такая же (Ctrl+D)">
              Копия
            </button>
            <button className={s.round} onClick={remove} title="Удалить (Delete)">
              <Icon name="trash" size={18} />
            </button>
          </div>
        )}
        <Seg<Tab>
          value={tab}
          onChange={pick}
          options={[
            ["shapes", "Наклейки"],
            ["emoji", "Эмодзи"],
            ["text", "Надписи"],
            ["draw", "Рисунок"],
          ]}
        />
        {tab === "shapes" && <Shapes own={own} place={place} add={add} addImages={(x) => void addImages(x)} />}
        {tab === "emoji" && <Emojis place={place} add={add} />}
        {tab === "text" && (
          <Texts
            text={text}
            setText={setText}
            chosen={chosen?.kind === "text" ? chosen : null}
            own={own}
            color={color}
            letter={(76 * unit) / w}
            place={place}
            add={add}
            change={(p) => sel && commit(change(sel, p))}
            unselect={() => setSel(null)}
          />
        )}
        {tab === "draw" && <Brushes brush={brush} setBrush={setBrush} width={widths[brush]} setWidth={(v) => setWidths({ ...widths, [brush]: v })} />}
        <Colors own={own} value={tone} off={!tinted} onChange={paint} />
      </div>
    </div>,
    document.body,
  );
}
