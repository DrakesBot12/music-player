"use client";
import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePlayer } from "@/store/player";
import { vinylOf } from "../deck/paint";
import { ownPlayStyle } from "../theme";
import { Icon } from "../ui/Icon";
import { type CollectionItem, useCollection } from "./collection";
import { PlaylistCover } from "./PlaylistCover";
import s from "./shelf.module.css";

interface Item extends CollectionItem {
  /** Толщина корешка, px: чем больше треков, тем толще */
  w: number;
}
const MIN = 34;
const thick = (n: number) => Math.round(Math.min(68, MIN + Math.sqrt(n) * 4));
const GAP = 4;

/** Раскладываем по полкам: на каждой корешки и место под одну открытую обложку */
function rowsOf(items: Item[], width: number, open: number): Item[][] {
  const rows: Item[][] = [];
  let left = 0;
  for (const it of items) {
    // одна из них всегда открыта, её корешка не видно — добавляем место самого тонкого
    if (!rows.length || left < it.w + GAP) {
      rows.push([]);
      left = width - open - 24 + MIN;
    }
    rows[rows.length - 1].push(it);
    left -= it.w + GAP;
  }
  return rows;
}

/** Плейлисты и альбомы корешками на полке. На каждой полке одна пластинка выдвинута обложкой к вам. */
export function Shelf() {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const items = useCollection();
  const all = items.map((it): Item => ({ ...it, w: thick(it.size) }));

  const open = width < 600 ? 190 : 250;
  return (
    <div ref={box} className={s.shelves} style={{ "--open": `${open}px` } as React.CSSProperties}>
      {width > 0 && rowsOf(all, width, open).map((row) => <Row key={row[0].key} row={row} />)}
      {!all.length && <p className="muted">Полка пока пуста: сюда встанут плейлисты и альбомы.</p>}
    </div>
  );
}

function Row({ row }: { row: Item[] }) {
  const [picked, setPicked] = useState(row[0].key);
  const now = row.some((r) => r.key === picked) ? picked : row[0].key;
  return (
    <div className={s.row}>
      {row.map((r) => {
        const on = r.key === now;
        const colors = r.first?.palette?.length ? r.first.palette : r.first?.color ? [r.first.color] : [];
        return (
          <div
            key={r.key}
            className={s.record}
            data-open={on || undefined}
            style={{ "--w": `${r.w}px`, "--spine": vinylOf(colors) } as React.CSSProperties}
            onPointerEnter={(e) => e.pointerType === "mouse" && setPicked(r.key)}
          >
            <Link
              href={r.href}
              aria-label={`${r.name}. ${r.sub}`}
              title={on ? undefined : r.name}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && setPicked(r.key)}
              onClick={(e) => {
                // пальцем: первое касание выдвигает, второе — открывает
                if (on) return;
                e.preventDefault();
                setPicked(r.key);
              }}
            >
              <span className={s.spine}>
                <b>{r.name}</b>
              </span>
              <span className={s.face}>
                <PlaylistCover playlist={r.list} size="var(--open)" radius={4} full={on} />
                <span className={s.name}>
                  <b className="ellipsis">{r.name}</b>
                  <small className="ellipsis">{r.sub}</small>
                </span>
              </span>
            </Link>
            <button
              className={`play-btn ${s.play}`}
              style={ownPlayStyle(r.first?.color)}
              disabled={!r.ids.length}
              tabIndex={on ? 0 : -1}
              aria-label={`Играть: ${r.name}`}
              onClick={() => usePlayer.getState().playList(r.ids, 0, false, r.href)}
            >
              <Icon name="play" size={20} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
