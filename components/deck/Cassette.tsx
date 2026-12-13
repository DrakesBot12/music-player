"use client";
import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { usePrefs, type VinylColor } from "@/store/prefs";
import { useUI } from "@/store/ui";
import { ArtistLinks } from "../track/ArtistLinks";
import { TrackTitle } from "../track/TrackTitle";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { useMediaQuery, useTrackColor, useTrackPalette } from "../hooks";
import { useFlip } from "./useFlip";
import { ScratchTime, useScratch } from "./scratch";
import { seeded, vinylOf } from "./paint";
import { blotPath, dotPath } from "../stickers/blot";
import { StickerLayer } from "../stickers/Stickers";
import { StickerEditor, type EditorBox } from "../stickers/StickerEditor";
import { loadStickers, useStickers } from "@/store/stickers";
import s from "./cassette.module.css";

/** Насколько корпус темнее живого фона — для стеклянных кнопок на нём */
export const CASSETTE_DIM: Record<VinylColor, number> = { black: 0.8, cover: 0.5, clear: 0.3 };

// Окошко 560 × 120: две катушки, плёнка переходит с левой на правую
const [LEFT, RIGHT, MID] = [150, 410, 60];
const HUB = 30;
const FULL = 92;
/** Радиус намотки: длина плёнки пропорциональна площади, а не радиусу */
const wound = (part: number) => Math.sqrt(HUB ** 2 + part * (FULL ** 2 - HUB ** 2));

/** Кляксы краски по всему корпусу: неровное пятно, потёки от него и капли рядом. У каждого трека свои */
function Blots({ seed, colors }: { seed: string; colors: string[] }) {
  const blots = useMemo(() => {
    const rnd = seeded(seed);
    const out: { d: string; fill: string; o: number }[] = [];
    // по одной на клетку 8 × 5, чтобы не сбивались в кучу и не оставляли пустых углов
    for (let cell = 0; cell < 40; cell++) {
      const x = ((cell % 8) + 0.1 + rnd() * 0.8) * 20;
      const y = (Math.floor(cell / 8) + 0.1 + rnd() * 0.8) * 20;
      const size = 0.7 + rnd() ** 3 * 5;
      let d = blotPath(rnd, x, y, size);
      // и мелкие брызги где попало рядом
      for (let k = 0; k < 5; k++) d += dotPath(x + (rnd() - 0.5) * 24, y + (rnd() - 0.5) * 24, 0.1 + rnd() ** 3 * 0.5);
      out.push({ d, fill: colors[Math.floor(rnd() * colors.length)], o: 0.75 + rnd() * 0.25 });
    }
    return out;
  }, [seed, colors]);
  return (
    <svg className={s.drops} viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">
      {blots.map((b, i) => (
        <path key={i} d={b.d} fill={b.fill} opacity={b.o} />
      ))}
    </svg>
  );
}

/** Какая часть трека сыграна к моменту at */
const played = (at: number) => {
  const d = engine.duration || usePlayer.getState().duration;
  return d ? Math.min(1, at / d) : 0;
};

/** Корпус: цвет, винты и кляксы */
function CassetteShell({ track, ref }: { track: Track | null; ref?: React.Ref<HTMLDivElement> }) {
  const color = usePrefs((p) => p.cassetteColor);
  const drops = usePrefs((p) => p.cassetteDrops);
  const palette = useTrackPalette(track);
  const accent = useTrackColor(track);
  return (
    <div ref={ref} className={s.shell} data-color={color} style={{ "--shell": vinylOf([accent, ...palette]) } as React.CSSProperties} aria-hidden>
      <i />
      <i />
      <i />
      <i />
      {drops && track && <Blots seed={track.id} colors={palette} />}
    </div>
  );
}

/** Бумажная наклейка с обложкой и названием; onEdit — карандаш в углу */
function CassetteLabel({ track, onEdit }: { track: Track | null; onEdit?: () => void }) {
  const [c1 = "#e2483d", c2 = "#f0a43a", c3 = "#2f7f86"] = useTrackPalette(track);
  const title = track?.title ?? "Моя волна";
  return (
    <div className={s.label} data-flip="" style={{ "--c1": c1, "--c2": c2, "--c3": c3 } as React.CSSProperties}>
      {track && (
        <button className={s.cover} onClick={() => useUI.getState().setFullscreen(true)} title="Открыть текст и полный экран (F)">
          <Cover key={track.id} track={track} full size="100%" radius={4} />
        </button>
      )}
      <div className={s.hand}>
        <h1 data-long={title.length > 26 || undefined}>{track ? <TrackTitle track={track} /> : title}</h1>
        <p>{track ? <ArtistLinks artist={track.artist} /> : "ваша музыка под настроение"}</p>
      </div>
      {onEdit && (
        <button className={s.side} onClick={onEdit} title="Наклейки и рисунки на кассете" aria-haspopup="dialog">
          <Icon name="edit" size={18} />
        </button>
      )}
    </div>
  );
}

/** Окошко с катушками; part — сколько сыграно, дальше рисунком управляют через ref */
function CassetteWindow({ part = 0, packs, reels }: { part?: number; packs?: React.Ref<SVGGElement>; reels?: React.Ref<SVGGElement> }) {
  return (
    <div className={s.window}>
      <svg viewBox="0 0 560 120" preserveAspectRatio="xMidYMid slice">
        <g ref={packs} className={s.tape}>
          <circle cx={LEFT} cy={MID} r={wound(1 - part)} />
          <circle cx={RIGHT} cy={MID} r={wound(part)} />
        </g>
        <g ref={reels}>
          {[LEFT, RIGHT].map((x) => (
            <g key={x} transform={`translate(${x} ${MID})`}>
              <circle r={HUB} fill="#e9e9ee" data-reel="" />
              <circle r="20" fill="#16161a" />
              {[0, 60, 120, 180, 240, 300].map((a) => (
                <rect key={a} x="-3" y="-21" width="6" height="9" rx="1.5" fill="#e9e9ee" transform={`rotate(${a})`} />
              ))}
              <circle cy="-25" r="2" fill="#9a9aa4" />
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}

/**
 * Кассета на главной вместо пластинки: прозрачный корпус под кнопками, наклейка с обложкой и названием
 * «от руки», в окошке крутятся катушки и перематывается плёнка. Катушку можно крутить рукой — это перемотка.
 * Редактор наклеек открывают два карандаша: на наклейке и в bar, рядом с «Настроить волну» (pencil — его класс).
 */
export function Cassette({ track, still, bar, pencil }: { track: Track | null; still: boolean; bar: HTMLElement | null; pencil: string }) {
  const playing = usePlayer((p) => p.playing);
  const rpm = usePrefs((p) => p.rpm);
  const calm = useMediaQuery("(prefers-reduced-motion: reduce)");
  const shell = useRef<HTMLDivElement>(null);
  const lifted = useRef(false);
  const reels = useRef<SVGGElement>(null);
  const packs = useRef<SVGGElement>(null);
  const st = useRef({ a: 0, b: 40, speed: 0, part: -1, held: null as { a: number; b: number } | null });
  const { scratch, handlers } = useScratch(null, !!track);
  const turn = scratch?.turn ?? null;
  const at = scratch?.at ?? null;
  const reel = scratch?.reel;
  const face = useFlip(track, shell, lifted, calm || still);
  const stickers = useStickers((x) => (face ? x.byId[face.id]?.cassette : undefined));
  const [edit, setEdit] = useState<{ track: Track; box: EditorBox; part: number; copy: { hero: number; inner: React.CSSProperties; move: string } } | null>(null);

  // наклейки нового трека нужны к моменту, когда кассета перевернётся
  useEffect(() => {
    if (track) void loadStickers(track.id);
  }, [track]);

  // вернулись на главную посреди трека — намотка верная сразу, до первого кадра
  useLayoutEffect(() => {
    const part = played(engine.time());
    st.current.part = part;
    packs.current?.children[0]?.setAttribute("r", wound(1 - part).toFixed(2));
    packs.current?.children[1]?.setAttribute("r", wound(part).toFixed(2));
  }, []);

  useEffect(() => {
    if (still) return;
    const spin = playing && !calm;
    const draw = (dt: number) => {
      const v = st.current;
      const part = played(at ?? engine.time());
      // новый трек или перемотка — плёнка перематывается, а не перескакивает
      v.part = v.part < 0 || calm ? part : v.part + (part - v.part) * (1 - Math.exp(-dt * 6));
      if (turn != null) v.speed = 0;
      else v.speed += ((spin ? rpm * 6 : 0) - v.speed) * (1 - Math.exp(-dt * 3));
      const [rl, rr] = [wound(1 - v.part), wound(v.part)];
      if (turn != null) {
        // та, что под пальцем, идёт за ним, вторую тянет плёнка
        v.held ??= { a: v.a, b: v.b };
        v.a = v.held.a + turn * (reel ? rr / rl : 1);
        v.b = v.held.b + turn * (reel ? 1 : rl / rr);
      } else {
        v.held = null;
        // лента идёт с одной скоростью: чем толще намотка, тем медленнее катушка
        v.a = (v.a - ((v.speed * 60) / rl) * dt) % 360;
        v.b = (v.b - ((v.speed * 60) / rr) * dt) % 360;
      }
      reels.current?.children[0]?.setAttribute("transform", `translate(${LEFT} ${MID}) rotate(${v.a.toFixed(2)})`);
      reels.current?.children[1]?.setAttribute("transform", `translate(${RIGHT} ${MID}) rotate(${v.b.toFixed(2)})`);
      packs.current?.children[0]?.setAttribute("r", rl.toFixed(2));
      packs.current?.children[1]?.setAttribute("r", rr.toFixed(2));
      return playing || v.speed > 0.2 || Math.abs(part - v.part) > 0.001;
    };
    let was = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, now - was) / 1000);
      was = now;
      raf = draw(dt) ? requestAnimationFrame(loop) : 0;
    };
    const go = () => {
      if (raf) return;
      was = performance.now();
      raf = requestAnimationFrame(loop);
    };
    go();
    // на паузе кадров нет — перемотка должна их разбудить
    const off = usePlayer.subscribe((p, w) => p !== w && go());
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [playing, calm, still, rpm, turn, at, reel]);

  const openEditor = () => {
    const el = shell.current;
    const inner = el?.parentElement;
    if (!el || !inner || !face) return;
    const css = getComputedStyle(inner);
    const hero = inner.parentElement!.clientWidth;
    const at = el.getBoundingClientRect();
    // кнопки плеера лежат поверх наклеек — в редакторе покажем их места
    const buttons = [...inner.querySelectorAll<HTMLElement>("button, [role=slider]")]
      .filter((x) => !x.closest("[data-flip]"))
      .map((x) => ({ r: x.getBoundingClientRect(), round: getComputedStyle(x).borderRadius }))
      .filter(({ r }) => r.width > 20 && r.height > 20)
      .map(({ r, round }) => ({ left: r.left - at.left, top: r.top - at.top, width: r.width, height: r.height, borderRadius: round }));
    setEdit({
      track: face,
      part: played(engine.time()),
      box: { w: el.offsetWidth, h: el.offsetHeight, round: parseFloat(getComputedStyle(el).borderRadius) || 26, buttons },
      copy: {
        hero,
        inner: { width: inner.offsetWidth, height: inner.offsetHeight, padding: css.padding, gap: css.rowGap },
        move: `translate(${-el.offsetLeft - (hero - inner.offsetWidth) / 2}px, ${-el.offsetTop}px)`,
      },
    });
  };

  return (
    <>
      <CassetteShell ref={shell} track={face} />
      <CassetteLabel track={face} onEdit={face ? openEditor : undefined} />
      <div className={s.deck} data-flip="" data-turn={scratch ? "" : undefined} {...handlers} aria-hidden>
        <ScratchTime scratch={scratch} />
        <CassetteWindow packs={packs} reels={reels} />
      </div>
      {/* слой есть всегда: он переворачивается вместе с корпусом */}
      <StickerLayer items={stickers} className={s.stickers} />
      {bar &&
        face &&
        createPortal(
          <button className={pencil} onClick={openEditor} title="Наклейки и рисунки на кассете" aria-haspopup="dialog">
            <Icon name="edit" size={18} />
          </button>,
          bar,
        )}
      {edit && (
        <StickerEditor track={edit.track} deck="cassette" box={edit.box} onClose={() => setEdit(null)}>
          {/* те же вложенные размеры, что на главной: от них зависит шрифт на бумаге */}
          <div className={s.copy} style={{ width: edit.copy.hero, transform: edit.copy.move }}>
            <div className={s.copyInner} style={edit.copy.inner}>
              <CassetteShell track={edit.track} />
              <CassetteLabel track={edit.track} onEdit={openEditor} />
              <div className={s.deck}>
                <CassetteWindow part={edit.part} />
              </div>
            </div>
          </div>
        </StickerEditor>
      )}
    </>
  );
}
