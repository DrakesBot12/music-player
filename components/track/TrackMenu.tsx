"use client";
import { PHONE } from "@/lib/phone";
import { useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useSleep } from "@/store/sleep";
import { removeTrack } from "@/store/devices";
import { useSync, withOthers } from "@/store/sync";
import { useUI } from "@/store/ui";
import { useMediaQuery } from "../hooks";
import { Menu, type MenuAnchor, type MenuItem } from "../ui/Menu";
import { TrackInfoModal } from "./TrackInfoModal";
import { TrackPath } from "../history/TrackPath";
import { statsHere } from "@/lib/stats/base";
import { TagEditor } from "../wave/TagEditor";

/** Меню «…» трека — как в ЯМ: нравится, следующим, в очередь, в плейлист и т. д. */
export function TrackMenu({
  track,
  anchor,
  onClose,
  playlistId,
}: {
  track: Track;
  anchor: MenuAnchor;
  onClose: () => void;
  playlistId?: string;
}) {
  const liked = useLibrary((s) => s.data.liked.includes(track.id));
  const disliked = useLibrary((s) => s.data.disliked.includes(track.id));
  const playlists = useLibrary((s) => s.data.playlists);
  const [info, setInfo] = useState(false);
  const [tags, setTags] = useState(false);
  const [path, setPath] = useState(false);
  const cloudLib = useLibrary((s) => s.kind === "cloud");
  const canEdit = useLibrary((s) => s.kind !== "cloud" || s.isAdmin);
  const shared = useSync(withOthers);
  const openingInfo = useRef(false);
  const lib = useLibrary.getState();
  const P = usePlayer.getState();
  const sleep = useSleep((x) => (x.atEnd ? ": до конца трека" : x.until != null ? `: ${Math.ceil(x.left / 60)} мин` : ""));
  const phone = useMediaQuery(PHONE);

  const items: MenuItem[] = [
    { label: liked ? "Убрать из «Мне нравится»" : "Нравится", icon: liked ? "heart-fill" : "heart", onClick: () => lib.toggleLike(track.id) },
    { label: disliked ? "Убрать оценку «Не нравится»" : "Не нравится", icon: "heart-off", onClick: () => lib.toggleDislike(track.id) },
    {
      label: "Открыть текст",
      icon: "lyrics-t",
      onClick: () => {
        // полноэкранный плеер закрывается сам, пока трека нет, — открываем после запуска
        const open = () => useUI.getState().setFullscreen(true, true);
        if (P.currentId() === track.id) open();
        else void P.playId(track.id).then(open);
      },
    },
    // на телефоне отдельной кнопки очереди нет
    ...(phone && P.currentId() === track.id
      ? [
          {
            label: "Очередь",
            icon: "list",
            onClick: () => {
              useUI.getState().setFullscreen(false);
              useUI.getState().setQueueOpen(true);
            },
          },
        ]
      : []),
    ...(P.currentId() === track.id ? [{ label: `Таймер сна${sleep}`, icon: "clock", onClick: () => useSleep.getState().setOpen(true) }] : []),
    { label: "Играть следующим", icon: "next", onClick: () => P.playNext(track.id) },
    { label: "Добавить в конец очереди", icon: "queue", onClick: () => P.enqueue(track.id) },
    ...(canEdit
      ? [
        {
          label: "Добавить в плейлист",
          icon: "plus",
          submenu: [
            {
              label: "Новый плейлист",
              icon: "plus",
              onClick: () => {
                const p = lib.createPlaylist(track.title, [track.id]);
                useUI.getState().toast(`Создан плейлист «${p.name}»`);
              },
            },
            ...playlists.map((p) => ({
              label: p.name,
              icon: "list",
              onClick: () => {
                lib.addToPlaylist(p.id, [track.id]);
                useUI.getState().toast(`Добавлено в «${p.name}»`);
              },
            })),
          ],
        },
        ]
      : []),
    ...(playlistId
      ? [
          {
            label: "Убрать из плейлиста",
            icon: "close",
            onClick: () =>
              lib.updateData((d) => {
                const p = d.playlists.find((x) => x.id === playlistId);
                if (p) p.trackIds = p.trackIds.filter((x) => x !== track.id);
              }),
          },
        ]
      : []),
    { divider: true, label: "" },
    {
      label: "О треке и редактирование",
      icon: "edit",
      onClick: () => {
        openingInfo.current = true;
        setInfo(true);
      },
    },
    {
      label: "Метки: настроение и жанр",
      icon: "sparkle",
      onClick: () => {
        openingInfo.current = true;
        setTags(true);
      },
    },
    ...(statsHere()
      ? [
          {
            label: "Путь трека",
            icon: "history",
            onClick: () => {
              openingInfo.current = true;
              setPath(true);
            },
          },
        ]
      : []),
    {
      label: shared ? "Удалить с этого устройства" : "Удалить из библиотеки",
      icon: "trash",
      danger: true,
      onClick: () => {
        const ask = shared
          ? `Удалить файлы «${track.title}» с этого устройства? Лайк и место в плейлистах останутся, на других устройствах песня не пропадёт.`
          : `Удалить «${track.title}» ${cloudLib ? "из облака" : "вместе с папкой трека"}? Это нельзя отменить.`;
        if (confirm(ask)) void removeTrack(track, "here");
      },
    },
    ...(shared
      ? [
          {
            label: "Удалить везде",
            icon: "trash" as const,
            danger: true,
            onClick: () => {
              if (confirm(`Удалить «${track.title}» везде? Лайк и место в плейлистах пропадут на всех устройствах. Здесь файлы удалятся сразу, а другие устройства сначала спросят.`))
                void removeTrack(track, "all");
            },
          },
        ]
      : []),
  ];

  if (tags) return <TagEditor track={track} onClose={onClose} />;
  if (path) return <TrackPath track={track} onClose={onClose} />;
  if (info) return <TrackInfoModal track={track} onClose={onClose} />;
  return (
    <Menu
      anchor={anchor}
      items={items}
      onClose={() => {
        // Пункт «О треке» открывает окно — меню закрываем, а родителя пока нет.
        if (!openingInfo.current) onClose();
        openingInfo.current = false;
      }}
    />
  );
}
