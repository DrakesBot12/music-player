"use client";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { Track } from "@/lib/types";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { usePrefs, type VinylColor } from "@/store/prefs";
import { useUI } from "@/store/ui";
import { ArtistLinks } from "../track/ArtistLinks";
import { TrackTitle } from "../track/TrackTitle";
import { Cover } from "../ui/Cover";
import { useMediaQuery, useTrackColor, useTrackPalette } from "../hooks";
import { useFlip } from "./useFlip";
import { ScratchTime, seeded, useScratch, vinylOf } from "./Vinyl";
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
    const n = (v: number) => v.toFixed(2);
    const out: { d: string; fill: string; o: number }[] = [];
    const dot = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0Z`;
    // по одной на клетку 8 × 5, чтобы не сбивались в кучу и не оставляли пустых углов
    for (let cell = 0; cell < 40; cell++) {
      const x = ((cell % 8) + 0.1 + rnd() * 0.8) * 20;
      const y = (Math.floor(cell / 8) + 0.1 + rnd() * 0.8) * 20;
      const size = 0.7 + rnd() ** 3 * 5;
      const points: [number, number][] = [];
      let d = "";
      const count = 22;
      const spikes = size > 1.6 ? 0.24 : 0.1;
      let was = false;
      for (let i = 0; i < count; i++) {
        const a = ((i + rnd() * 0.5) / count) * 2 * Math.PI;
        const spike: boolean = !was && rnd() < spikes;
        was = spike;
        const r = size * (spike ? 1.35 + rnd() * 0.9 : 0.78 + rnd() * 0.28);
        points.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
        // от потёка оторвались капли
        if (spike) for (let k = 0, far = r; k < 2; k++) d += dot(x + Math.cos(a) * (far += size * (0.25 + rnd() * 0.6)), y + Math.sin(a) * far, size * (0.05 + rnd() * 0.12));
      }
      const mid = (i: number) => {
        const [p, q] = [points[i % count], points[(i + 1) % count]];
        return `${n((p[0] + q[0]) / 2)} ${n((p[1] + q[1]) / 2)}`;
      };
      d += `M${mid(0)}` + points.map((_, i) => `Q${points[(i + 1) % count].map(n).join(" ")} ${mid(i + 1)}`).join("") + "Z";
      // и мелкие брызги где попало рядом
      for (let k = 0; k < 5; k++) d += dot(x + (rnd() - 0.5) * 24, y + (rnd() - 0.5) * 24, 0.1 + rnd() ** 3 * 0.5);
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

/**
 * Кассета на главной вместо пластинки: прозрачный корпус под кнопками, наклейка с обложкой и названием
 * «от руки», в окошке крутятся катушки и перематывается плёнка. Катушку можно крутить рукой — это перемотка.
 */
export function Cassette({ track, still }: { track: Track | null; still: boolean }) {
  const playing = usePlayer((p) => p.playing);
  const rpm = usePrefs((p) => p.rpm);
  const calm = useMediaQuery("(prefers-reduced-motion: reduce)");
  const shell = useRef<HTMLDivElement>(null);
  const lifted = useRef(false);
  const reels = useRef<SVGGElement>(null);
  const packs = useRef<SVGGElement>(null);
  const st = useRef({ a: 0, b: 40, speed: 0, part: -1, held: null as { a: number; b: number } | null });
  const color = usePrefs((p) => p.cassetteColor);
  const drops = usePrefs((p) => p.cassetteDrops);
  const { scratch, handlers } = useScratch(null, !!track);
  const turn = scratch?.turn ?? null;
  const at = scratch?.at ?? null;
  const reel = scratch?.reel;
  const face = useFlip(track, shell, lifted, calm || still);
  const palette = useTrackPalette(face);
  const [c1 = "#e2483d", c2 = "#f0a43a", c3 = "#2f7f86"] = palette;
  const accent = useTrackColor(face);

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

  const title = face?.title ?? "Моя волна";
  return (
    <>
      <div ref={shell} className={s.shell} data-color={color} style={{ "--shell": vinylOf([accent, ...palette]) } as React.CSSProperties} aria-hidden>
        <i />
        <i />
        <i />
        <i />
        {drops && face && <Blots seed={face.id} colors={palette} />}
      </div>
      <div className={s.label} data-flip="" style={{ "--c1": c1, "--c2": c2, "--c3": c3 } as React.CSSProperties}>
        {face && (
          <button className={s.cover} onClick={() => useUI.getState().setFullscreen(true)} title="Открыть текст и полный экран (F)">
            <Cover key={face.id} track={face} full size="100%" radius={4} />
          </button>
        )}
        <div className={s.hand}>
          <h1 data-long={title.length > 26 || undefined}>{face ? <TrackTitle track={face} /> : title}</h1>
          <p>{face ? <ArtistLinks artist={face.artist} /> : "ваша музыка под настроение"}</p>
        </div>
        <b className={s.side} aria-hidden>
          A
        </b>
      </div>
      <div className={s.deck} data-flip="" data-turn={scratch ? "" : undefined} {...handlers} aria-hidden>
        <ScratchTime scratch={scratch} />
        <div className={s.window}>
        <svg viewBox="0 0 560 120" preserveAspectRatio="xMidYMid slice">
          <g ref={packs} className={s.tape}>
            <circle cx={LEFT} cy={MID} r={FULL} />
            <circle cx={RIGHT} cy={MID} r={HUB} />
          </g>
          <g ref={reels}>{[LEFT, RIGHT].map((x) => (
            <g key={x} transform={`translate(${x} ${MID})`}>
              <circle r={HUB} fill="#e9e9ee" data-reel="" />
              <circle r="20" fill="#16161a" />
              {[0, 60, 120, 180, 240, 300].map((a) => (
                <rect key={a} x="-3" y="-21" width="6" height="9" rx="1.5" fill="#e9e9ee" transform={`rotate(${a})`} />
              ))}
              <circle cy="-25" r="2" fill="#9a9aa4" />
            </g>
          ))}</g>
        </svg>
        </div>
      </div>
    </>
  );
}
