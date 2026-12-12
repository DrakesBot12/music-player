"use client";
import { useState } from "react";
import type { Track } from "@/lib/types";
import { parseYouTubeId } from "@/lib/online";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { resolveStyle } from "@/lib/defaults";
import { useTrackColor, shade } from "../hooks";
import { Icon } from "../ui/Icon";
import { Field, Color } from "./controls";
import f from "../forms.module.css";
import s from "./panels.module.css";

export function BackgroundPanel({ track }: { track: Track }) {
  const lib = useLibrary.getState();
  const bg = track.background;
  const color = useTrackColor(track);
  const data = useLibrary((l) => l.data);
  // в brat-виде весь экран занят цветной плашкой — фон трека там не рисуется
  const brat = resolveStyle(track, data).display === "brat";
  const [over, setOver] = useState(false);
  const [yt, setYt] = useState(bg?.kind === "youtube" ? `https://youtu.be/${bg.videoId}` : "");
  const [start, setStart] = useState(bg?.kind === "youtube" ? bg.start : 0);
  const [end, setEnd] = useState(bg?.kind === "youtube" ? bg.end : 7);

  const applyFile = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("video/") && !file.type.startsWith("image/")) {
      toast("Нужно видео или картинка");
      return;
    }
    try {
      if (await lib.setBackgroundFile(track.id, file)) toast(lib.kind === "cloud" ? "Фон сохранён" : "Фон сохранён в папку трека");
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
    toast(brat ? "Клип сохранён, но в виде brat фон не виден — переключите вид на «Классический»" : "Клип будет играть на фоне, пока трек играет");
  };

  return (
    <>
      <div className={s.block}>
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
          Фон играет вместе с треком. На паузе он останавливается и плавно перекрашивается в цвет — замерший кадр не висит.
        </div>
        {brat && (
          <div className={s.tapHint}>
            Сейчас у трека вид <b>brat</b> — он закрывает весь экран своим цветом, и фон трека не виден. Чтобы увидеть фон, в «Оформлении текста» выберите вид «Классический».
          </div>
        )}
        <div className="row">
          <span className="label" style={{ margin: 0 }}>Сейчас:</span>
          <b style={{ fontSize: 13 }}>
            {!bg ? "нет" : bg.kind === "youtube" ? `клип YouTube ${bg.start}–${bg.end} с` : bg.media === "video" ? `видео (${bg.file})` : `картинка (${bg.file})`}
          </b>
          {bg && (
            <button className="btn small ghost danger" onClick={() => lib.setBackground(track.id, null)}>
              Убрать
            </button>
          )}
        </div>
      </div>

      <div className={s.block}>
        <div className={s.blockTitle}>Видео или картинка</div>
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

      <div className={s.block}>
        <div className={s.blockTitle}>Цвет на паузе</div>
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
