"use client";
import { useEffect, useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { usePlayer } from "@/store/player";
import { useCover } from "../hooks";

const OUT_MS = 230;
const IN_MS = 520;

/**
 * Новый трек — новая сторона: пластинка (или кассета) встаёт ребром, и на обороте уже другая обложка.
 * Вместе с plate переворачиваются соседние части с пометкой data-flip.
 * Возвращает, что сейчас на ней нарисовано.
 */
export function useFlip(track: Track | null, plate: React.RefObject<HTMLDivElement | null>, liftedRef: React.RefObject<boolean>, skip: boolean): Track | null {
  const [face, setFace] = useState(track);
  // вперёд — переворот в одну сторону, назад — в другую
  const index = usePlayer((p) => p.index);
  const [nav, setNav] = useState({ index, dir: 1 });
  if (nav.index !== index) setNav({ index, dir: index >= nav.index ? 1 : -1 });
  const dir = nav.dir;
  useCover(track); // обложка грузится, пока пластинка переворачивается
  const id = track?.id;
  const now = useRef({ track, dir, skip, shown: face?.id });
  useEffect(() => {
    now.current = { ...now.current, track, dir, skip };
  });
  useEffect(() => {
    const el = plate.current;
    const v = now.current;
    if (!el || v.shown === id) return;
    const parts = [el, ...(el.parentElement?.querySelectorAll(":scope > [data-flip]") ?? [])];
    const spin = (from: number, to: number, o: KeyframeAnimationOptions) =>
      parts.map((x) => x.animate([from, to].map((d) => ({ transform: `perspective(2600px) rotateY(${d}deg)` })), o));
    const quick = v.skip || !v.shown || !id;
    const turn = 90 * v.dir;
    liftedRef.current = !quick;
    const out = spin(0, turn, { duration: quick ? 0 : OUT_MS, easing: "cubic-bezier(.5,0,.9,.5)", fill: "forwards" });
    let back: Animation[] = [];
    out[0].finished.then(
      () => {
        now.current.shown = id;
        setFace(now.current.track);
        back = spin(-turn, 0, { duration: quick ? 0 : IN_MS, easing: "cubic-bezier(.15,.75,.25,1)" });
        out.forEach((x) => x.cancel());
        back[0].finished.then(
          () => {
            liftedRef.current = false;
          },
          () => {},
        );
      },
      () => {},
    );
    return () => {
      [...out, ...back].forEach((x) => x.cancel());
      liftedRef.current = false;
    };
  }, [id, plate, liftedRef]);
  return face?.id === id ? track : face;
}
