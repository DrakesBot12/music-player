"use client";
import { useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useSleep } from "@/store/sleep";
import { useUI } from "@/store/ui";
import { useMediaQuery } from "../hooks";
import { Menu, type MenuAnchor, type MenuItem } from "../ui/Menu";
import { TrackInfoModal } from "./TrackInfoModal";
import { RequestDeleteModal } from "./RequestDeleteModal";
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
  const playlists = useLibrary((s) => s.data.playlists);
  const [info, setInfo] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [tags, setTags] = useState(false);
  const [path, setPath] = useState(false);
  const cloudLib = useLibrary((s) => s.kind === "cloud");
  const canEdit = useLibrary((s) => s.kind !== "cloud" || s.isAdmin);
  const openingInfo = useRef(false);
  const lib = useLibrary.getState();
  const P = usePlayer.getState();
  const sleep = useSleep((x) => (x.atEnd ? ": до конца трека" : x.until != null ? `: ${Math.ceil(x.left / 60)} мин` : ""));
  const phone = useMediaQuery("(max-width: 860px)");

  const items: MenuItem[] = [
    { label: liked ? "Убрать из «Мне нравится»" : "Нравится", icon: liked ? "heart-fill" : "heart", onClick: () => lib.toggleLike(track.id) },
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
    canEdit
      ? {
          label: "Удалить из библиотеки",
          icon: "trash",
          danger: true,
          onClick: () => {
            const what = cloudLib ? "из общей библиотеки (у всех)" : "вместе с папкой трека";
            if (confirm(`Удалить «${track.title}» ${what}? Это нельзя отменить.`)) lib.deleteTrack(track.id);
          },
        }
      : {
          label: "Попросить удалить",
          icon: "trash",
          danger: true,
          onClick: () => {
            openingInfo.current = true;
            setAskDelete(true);
          },
        },
  ];

  if (askDelete) return <RequestDeleteModal track={track} onClose={onClose} />;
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
