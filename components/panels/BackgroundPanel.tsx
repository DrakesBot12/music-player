"use client";
import { useState } from "react";
import type { BratOptions, Track } from "@/lib/types";
import { parseYouTubeId } from "@/lib/online/search";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { splitStyle } from "@/lib/defaults";
import { BRAT_THEMES } from "@/lib/brat/themes";
import { readableOn, shade } from "@/lib/theme/color";
import { useTrackColor } from "../hooks";
import { Icon } from "../ui/Icon";
import { ContrastWarn, Field, Color, PanelReset, Section, Seg, Switch } from "./controls";
import { ScopeSeg, useStyleLayer } from "./useStyleLayer";
import f from "../forms.module.css";
import s from "./panels.module.css";

export function BackgroundPanel({ track }: { track: Track }) {
  const lib = useLibrary.getState();
  const bg = track.background;
  const color = useTrackColor(track);
  const { scope, setScope, eff, layer, writeLayer, patch, patchBrat } = useStyleLayer(track);
  const brat = eff.display === "brat";
  const o = eff.brat;
  const th = BRAT_THEMES[o.theme] ?? BRAT_THEMES.green;
  const bgMode = o.bgMode ?? (o.bg ? "color" : "theme");
  const bratOptions: [NonNullable<BratOptions["bgMode"]>, string][] = [
    ["theme", "Тема"],
    ["cover", "Обложка"],
    ["color", "Свой цвет"],
  ];
  if (bg) bratOptions.push(["media", "Картинка или видео"]);
  // какой цвет сейчас под текстом (у мигающих тем и картинки — неизвестно)
  const under = !brat
    ? eff.background === "color" ? eff.backgroundColor : shade(color, 0.42)
    : bgMode === "cover" ? color : bgMode === "color" ? (o.bg ?? th.bg) : bgMode === "theme" && !th.cycle ? th.bg : null;

  /** В brat картинка видна, только если выбрана фоном: поставили — выбираем, убрали — возвращаем цвет */
  const showMedia = (on: boolean) => {
    if (!brat || (!on && bgMode !== "media")) return;
    const was = useLibrary.getState().byId[track.id]?.style;
    lib.setTrackStyle(track.id, { ...was, brat: { ...was?.brat, bgMode: on ? "media" : "theme" } as BratOptions });
  };
  const [over, setOver] = useState(false);
  const [yt, setYt] = useState(bg?.kind === "youtube" ? `https://youtu.be/${bg.videoId}` : "");
  const [start, setStart] = useState(bg?.kind === "youtube" ? bg.start : 0);
  const [end, setEnd] = useState(bg?.kind === "youtube" ? bg.end : 7);

  // фон в слое: цвет, живой фон и фон brat; текст и звук лежат рядом — их не трогаем
  const { background: _1, backgroundColor: _2, visualizer: _3, brat: _4, ...sound } = splitStyle(layer).rest;
  const colored = [_1, _2, _3, _4].some((x) => x !== undefined);
  const whole = scope === "track" && (!!bg || !!track.pauseColor);
  const reset = async () => {
    if (scope === "track" && bg && !confirm("Сбросить фон? Картинка, видео или клип этого трека тоже уберутся.")) return;
    const next = { ...splitStyle(layer).text, ...sound };
    writeLayer(Object.keys(next).length ? next : undefined);
    if (whole) {
      if (bg) await lib.setBackground(track.id, null);
      if (track.pauseColor) void lib.updateTrack(track.id, { pauseColor: undefined });
    }
    toast("Фон сброшен");
  };

  const applyFile = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("video/") && !file.type.startsWith("image/")) {
      toast("Нужно видео или картинка");
      return;
    }
    try {
      if (await lib.setBackgroundFile(track.id, file)) {
        showMedia(true);
        toast(lib.kind === "cloud" ? "Фон сохранён" : "Фон сохранён в папку трека");
      }
    } catch (e) {
      toast(`Фон не сохранился: ${(e as Error).message}`);
    }
  };

  const applyYouTube = async () => {
    const id = parseYouTubeId(yt);
    if (!id) {
      toast("Не похоже на ссылку YouTube");
      return;
    }
    const e = end > start ? end : start + 7;
    await lib.setBackground(track.id, { kind: "youtube", videoId: id, start, end: e });
    showMedia(true);
    toast("Клип будет играть на фоне, пока трек играет");
  };

  return (
    <>
      <PanelReset onClick={() => void reset()} off={!colored && !whole} title={scope === "track" ? "Вернуть цвет обложки и живой фон, убрать картинку, видео или клип" : "Вернуть цвет обложки и живой фон"} />
      <div className={s.block}>
        <ScopeSeg scope={scope} onChange={setScope} artist={track.artist} />
        {brat ? (
          <Field label="Фон экрана">
            <Seg value={bgMode} onChange={(m) => patchBrat({ bgMode: m, bg: m === "color" ? (o.bg ?? th.bg) : layer.brat?.bg })} options={bratOptions} />
          </Field>
        ) : (
          <Field label="Фон экрана">
            <Seg
              value={eff.background}
              onChange={(background) => patch({ background })}
              options={[
                ["cover", "Цвет обложки"],
                ["color", "Свой цвет"],
              ]}
            />
          </Field>
        )}
        {(brat ? bgMode : eff.background) === "color" && (
          <Field label="Цвет фона">
            {brat ? (
              <Color value={o.bg ?? th.bg} onChange={(c) => patchBrat({ bg: c })} />
            ) : (
              <Color value={eff.backgroundColor} onChange={(backgroundColor) => patch({ backgroundColor })} />
            )}
          </Field>
        )}
        {under && (!brat || o.color) && (brat || !bg) && <ContrastWarn fg={brat ? (o.color ?? readableOn(under)) : eff.color} bg={under} />}
        <Field label="Живой фон" hint="Цветные пятна из цветов обложки, которые дышат под музыку">
          {brat ? (
            <Switch value={o.live ?? (!!th.glow && eff.visualizer)} onChange={(live) => patchBrat({ live })} />
          ) : (
            <Switch value={eff.visualizer} onChange={(visualizer) => patch({ visualizer })} />
          )}
        </Field>
        {bg && !brat && <div className="muted" style={{ fontSize: 12 }}>У трека стоит своя картинка или видео, они закрывают цвет и живой фон.</div>}
      </div>

      <Section>Своя картинка или видео</Section>
      <div className={s.block}>
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
          Только для этого трека. Фон играет вместе с музыкой, а на паузе плавно перекрашивается в цвет.
        </div>
        <div className="row">
          <span className="label" style={{ margin: 0 }}>Сейчас:</span>
          <b style={{ fontSize: 13 }}>
            {!bg ? "нет" : bg.kind === "youtube" ? `клип YouTube ${bg.start}–${bg.end} с` : bg.media === "video" ? `видео (${bg.file})` : `картинка (${bg.file})`}
          </b>
          {bg && (
            <button className="btn small ghost danger" onClick={() => void Promise.resolve(lib.setBackground(track.id, null)).then(() => showMedia(false))}>
              Убрать
            </button>
          )}
        </div>
      </div>

      <div className={s.block}>
        <div className={s.blockTitle}>Файл</div>
        <label
          className={`${f.dropArea} ${over ? f.over : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            applyFile(e.dataTransfer.files[0]);
          }}
          style={{ cursor: "pointer", display: "block" }}
        >
          <Icon name="upload" size={22} />
          <div style={{ marginTop: 6 }}>Перетащите mp4 / webm / gif / jpg или нажмите</div>
          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>Короткий зацикленный отрывок 5–10 с выглядит лучше всего</div>
          <input type="file" accept="video/*,image/*" hidden onChange={(e) => applyFile(e.target.files?.[0])} />
        </label>
      </div>

      <div className={s.block}>
        <div className={s.blockTitle}>Клип с YouTube</div>
        <input className="input" placeholder="Ссылка на видео" value={yt} onChange={(e) => setYt(e.target.value)} />
        <div className="row">
          <label className="grow">
            <span className="label">С секунды</span>
            <input className="input" type="number" min={0} value={start} onChange={(e) => setStart(Number(e.target.value))} />
          </label>
          <label className="grow">
            <span className="label">По секунду</span>
            <input className="input" type="number" min={0} value={end} onChange={(e) => setEnd(Number(e.target.value))} />
          </label>
        </div>
        <button className="btn" onClick={applyYouTube}>
          <Icon name="youtube" size={16} /> Поставить клип
        </button>
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
          Клип встраивается плеером YouTube без звука и не скачивается. Нужен доступ к youtube.com. Многие официальные клипы лейблы запрещают встраивать — тогда
          появится сообщение. В начале клипа часто чёрная заставка: выберите отрывок с картинкой (например, с 30 по 40 секунду).
        </div>
      </div>

      <Section>Цвет на паузе</Section>
      <div className={s.block}>
        <Field label="Цвет">
          <Color value={track.pauseColor || shade(color, 0.42)} onChange={(pauseColor) => lib.updateTrack(track.id, { pauseColor })} />
        </Field>
        {track.pauseColor && (
          <button className="btn small ghost" onClick={() => lib.updateTrack(track.id, { pauseColor: undefined })}>
            Вернуть средний цвет обложки
          </button>
        )}
      </div>
    </>
  );
}
