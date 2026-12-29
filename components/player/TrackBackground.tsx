"use client";
import { useEffect, useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { getBackgroundUrl, useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { toast } from "@/store/ui";
import s from "./fullscreen.module.css";

let ytReady: Promise<void> | null = null;
/** Загрузить плеер YouTube. Если youtube.com недоступен (нет сети, блокировка) — ошибка через 15 с. */
function loadYouTubeApi(): Promise<void> {
  if (ytReady) return ytReady;
  ytReady = new Promise<void>((resolve, reject) => {
    if (window.YT?.Player) return resolve();
    const timer = setTimeout(() => reject(new Error("timeout")), 15000);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      clearTimeout(timer);
      resolve();
    };
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.onerror = () => {
      clearTimeout(timer);
      reject(new Error("network"));
    };
    document.head.appendChild(tag);
  }).catch((e) => {
    ytReady = null; // в следующий раз попробуем снова
    throw e;
  });
  return ytReady;
}

/** Убрать субтитры: у плеера нет официального выключателя, поэтому пробуем все известные способы. */
function hideCaptions(p: YTPlayer) {
  try {
    p.unloadModule?.("captions");
    p.unloadModule?.("cc");
    p.setOption?.("captions", "track", {});
  } catch {
    /* старые версии плеера — просто не трогаем */
  }
}

/** Коды ошибок плеера YouTube → понятное объяснение. */
function ytErrorText(code: number): string {
  if (code === 101 || code === 150) return "YouTube не даёт показать этот клип: автор запретил встраивать его на другие сайты, или ролик недоступен. Попробуйте другую загрузку клипа (lyric video, фан-залив) или свой файл видео.";
  if (code === 100) return "Клип не найден: удалён или закрыт.";
  if (code === 2) return "Ссылка на клип неправильная.";
  if (code === 5) return "Плеер YouTube не смог воспроизвести клип.";
  if (code === 153) return "YouTube не принял встраивание (ошибка настройки плеера).";
  return `YouTube не показал клип (ошибка ${code}).`;
}

/**
 * Фон трека: видео/картинка/YouTube-клип.
 * Играет вместе с треком. На паузе видео останавливается и плавно перекрывается цветом
 * (средний цвет обложки или выбранный), чтобы не висел замерший кадр.
 */
export function TrackBackground({ track, color }: { track: Track; color: string }) {
  const playing = usePlayer((p) => p.playing);
  const version = useLibrary((l) => l.version);
  const bg = track.background;
  const [url, setUrl] = useState<{ key: string; url: string | null } | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const ytBox = useRef<HTMLDivElement>(null);
  const yt = useRef<YTPlayer | null>(null);
  /** Клип показываем, только когда он реально играет: на старте и на паузе YouTube рисует свои значки */
  const [ytShown, setYtShown] = useState(false);
  const key = `${track.id}|${bg?.kind === "file" ? bg.file : ""}|${version}`;

  useEffect(() => {
    if (bg?.kind !== "file") return;
    let alive = true;
    getBackgroundUrl(track).then((u) => alive && setUrl({ key, url: u }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Видео-файл: играем/стоим вместе с треком.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (playing) v.play().catch(() => {});
    else v.pause();
  }, [playing, url]);

  // YouTube-клип: отрезок start–end по кругу, без звука.
  const ytId = bg?.kind === "youtube" ? bg.videoId : null;
  const ytStart = bg?.kind === "youtube" ? bg.start : 0;
  const ytEnd = bg?.kind === "youtube" ? bg.end : 0;
  useEffect(() => {
    if (!ytId || !ytBox.current) return;
    let alive = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    let wait: ReturnType<typeof setTimeout> | null = null;
    const host = document.createElement("div");
    ytBox.current.appendChild(host);
    const failed = () => {
      if (alive) toast("Не удалось загрузить YouTube: нет интернета или youtube.com недоступен (заблокирован у провайдера). Клип на фоне не появится.");
    };
    loadYouTubeApi().then(() => {
      if (!alive || !window.YT) return;
      yt.current = new window.YT.Player(host, {
        videoId: ytId,
        playerVars: {
          autoplay: 1,
          mute: 1,
          controls: 0,
          disablekb: 1,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          iv_load_policy: 3, // без аннотаций
          cc_load_policy: 0, // без субтитров
          fs: 0,
          start: Math.floor(ytStart),
        },
        events: {
          onReady: (e) => {
            e.target.mute();
            hideCaptions(e.target);
            if (usePlayer.getState().playing) e.target.playVideo();
            else e.target.pauseVideo();
          },
          onStateChange: (e) => {
            const S = window.YT!.PlayerState;
            if (e.data === S.ENDED) e.target.seekTo(ytStart, true);
            if (wait) clearTimeout(wait);
            wait = null;
            if (e.data === S.PLAYING) {
              hideCaptions(e.target); // модуль субтитров подгружается при запуске — выгружаем ещё раз
              // заголовок ролика YouTube показывает первые секунды — проявляемся чуть позже
              wait = setTimeout(() => alive && setYtShown(true), 600);
            } else if (e.data === S.BUFFERING) {
              // короткая подгрузка незаметна, а долгая рисует поверх клипа крутилку YouTube — тогда прячем
              wait = setTimeout(() => alive && setYtShown(false), 400);
            } else setYtShown(false); // на паузе и в конце YouTube показывает свои кнопки и другие ролики
          },
          onError: (e) => {
            if (alive) toast(ytErrorText(e.data));
          },
        },
      });
      timer = setInterval(() => {
        const p = yt.current;
        if (!p?.getCurrentTime) return;
        // в последние секунды YouTube выводит поверх клипа плитки других роликов — начинаем заново раньше них
        const dur = p.getDuration() || 0;
        const tail = dur > 60 ? dur - 20 : dur - 1;
        const stop = ytEnd > ytStart ? Math.min(ytEnd, tail > ytStart ? tail : ytEnd) : tail;
        if (stop > ytStart && p.getCurrentTime() >= stop) p.seekTo(ytStart, true);
      }, 200);
    }, failed);
    return () => {
      alive = false;
      setYtShown(false);
      if (timer) clearInterval(timer);
      if (wait) clearTimeout(wait);
      yt.current?.destroy?.();
      yt.current = null;
      host.remove();
    };
  }, [ytId, ytStart, ytEnd]);

  useEffect(() => {
    const p = yt.current;
    if (!p?.playVideo) return;
    if (playing) p.playVideo();
    else p.pauseVideo();
  }, [playing]);

  if (!bg) return null;
  const pauseColor = track.pauseColor || color;
  const fileUrl = url?.key === key ? url.url : null;

  return (
    <div className={s.trackBg}>
      {bg.kind === "file" && fileUrl && bg.media === "video" && (
        <video ref={video} className={s.bgMedia} src={fileUrl} muted loop playsInline autoPlay={playing} />
      )}
      {bg.kind === "file" && fileUrl && bg.media === "image" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={s.bgMedia} src={fileUrl} alt="" />
      )}
      {bg.kind === "youtube" && <div ref={ytBox} className={`${s.bgMedia} ${s.yt}`} style={{ opacity: ytShown && playing ? 1 : 0 }} />}
      <div className={s.bgScrim} />
      <div className={s.bgPause} style={{ background: pauseColor, opacity: playing ? 0 : 1 }} />
    </div>
  );
}
