"use client";
import { useState } from "react";
import type { Track } from "@/lib/types";
import type { YouTubeClip } from "@/lib/online/youtube";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { Icon } from "../ui/Icon";
import s from "../../app/search/search.module.css";

export function YouTubeClipCard({ clip, targetTrack }: { clip: YouTubeClip; targetTrack?: Track }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const setBackground = async () => {
    if (!targetTrack || saving) return;
    setSaving(true);
    try {
      await useLibrary.getState().setBackground(targetTrack.id, { kind: "youtube", videoId: clip.id, start: 0, end: 10 });
      toast(`Клип выбран фоном для «${targetTrack.title}»`);
    } catch (error) {
      toast(`Фон не сохранился: ${error instanceof Error ? error.message : "ошибка"}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className={s.videoCard}>
      {open ? (
        <iframe
          className={s.videoFrame}
          src={`https://www.youtube-nocookie.com/embed/${clip.id}?autoplay=1&rel=0`}
          title={clip.title}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      ) : (
        <button className={s.videoThumb} onClick={() => setOpen(true)} aria-label={`Воспроизвести: ${clip.title}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={clip.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" />
          <span className={s.videoPlay}><Icon name="play" size={22} /></span>
        </button>
      )}
      <div className={s.videoMeta}>
        <b title={clip.title}>{clip.title}</b>
        <span>{clip.channel}</span>
        <div className={s.videoActions}>
          <button className="btn small" onClick={() => setOpen((value) => !value)}>
            <Icon name={open ? "close" : "play"} size={14} /> {open ? "Закрыть" : "Смотреть"}
          </button>
          <button className="btn small ghost" onClick={() => void setBackground()} disabled={!targetTrack || saving} title={targetTrack ? `Назначить фоном: ${targetTrack.title}` : "Найдите трек в своей библиотеке"}>
            <Icon name="wallpaper" size={14} /> Фоном
          </button>
        </div>
      </div>
    </article>
  );
}
