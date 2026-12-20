"use client";
// Что есть в библиотеке и что с ней можно сделать.
import type { BackgroundSpec, LibraryData, LyricStyle, Playlist, Track, TrackMeta } from "@/lib/types";
import { type StorageKind } from "@/lib/storage/fs";
import { type LooseFile } from "@/lib/library/import";
import { type Stickers } from "@/lib/stickers";

export type LibStatus = "init" | "need-root" | "need-permission" | "loading" | "ready" | "unsupported";

export interface LibState {
  status: LibStatus;
  kind: StorageKind | null;
  root: FileSystemDirectoryHandle | null;
  pendingRoot: FileSystemDirectoryHandle | null;
  tracks: Track[];
  byId: Record<string, Track>;
  data: LibraryData;
  progress: { done: number; total: number } | null;
  importing: { done: number; total: number } | null;
  /** Остановить импорт и удалить всё, что он успел добавить. */
  cancelImport(): void;
  version: number; // растёт при изменении файлов трека (обложка, текст)
  /** В папке нашлись треки не по формату «папка = трек» — спрашиваем, разложить ли. */
  loose: { audioCount: number; lyricsCount: number; items: LooseFile[] } | null;
  /** Разложить найденные файлы по папкам треков (оригиналы убираются после успешного переноса). */
  organizeLoose(): Promise<void>;
  /** «Нет» — больше не спрашивать про эти же файлы. */
  dismissLoose(): void;
  /** После раскладки в папке остались файлы-повторы уже добавленных треков. */
  leftovers: { names: string[]; files: LooseFile[] } | null;
  /** Удалить файлы-повторы с диска. */
  removeLeftovers(): Promise<void>;
  /** Оставить их в папке и больше не предлагать разложить. */
  keepLeftovers(): Promise<void>;

  /** Облако: вошёл владелец — можно менять и удалять. */
  isAdmin: boolean;
  /** Облако: можно ли менять общую библиотеку (локальные библиотеки — всегда). */
  canEdit(): boolean;
  init(): Promise<void>;
  grant(): Promise<void>;
  chooseDisk(): Promise<void>;
  chooseBrowser(): Promise<void>;
  chooseCloud(): Promise<void>;
  switchLibrary(): Promise<void>;
  rescan(): Promise<void>;
  importFiles(files: { file: File; path: string }[], opts?: { sources?: Map<File, LooseFile> }): Promise<void>;
  /** auto — посчитала сама Лира; touch — руками поменяли файл рядом: lyrics, cover, background, stickers */
  updateTrack(id: string, patch: Partial<TrackMeta>, opts?: { auto?: boolean; touch?: string }): Promise<void>;
  /** true — трек удалён; false — не получилось, причина уже показана */
  /** keepLinks — убрать только файлы: лайк и место в плейлистах останутся (песня есть на другом своём устройстве) */
  deleteTrack(id: string, opts?: { keepLinks?: boolean }): Promise<boolean>;
  /** quiet — не считать это действием пользователя (статистика) */
  updateData(fn: (d: LibraryData) => LibraryData | void, opts?: { quiet?: boolean }): void;
  toggleLike(id: string): void;
  createPlaylist(name: string, ids?: string[]): Playlist;
  addToPlaylist(pid: string, ids: string[]): void;
  readLyrics(id: string): Promise<string | null>;
  /** Текст без таймингов (lyrics.txt), если он есть. */
  readPlainLyrics(id: string): Promise<string | null>;
  /** quiet — не ругаться, если менять нельзя (автопоиск текста у гостя). */
  writeLyrics(id: string, text: string | null, opts?: { quiet?: boolean }): Promise<void>;
  /** false — менять нельзя (гость), об этом уже сказано */
  /** Наклейки на кассете и пластинке трека */
  readStickers(id: string): Promise<Stickers>;
  writeStickers(id: string, items: Stickers): Promise<void>;
  setCover(id: string, blob: Blob): Promise<boolean>;
  setBackgroundFile(id: string, file: File): Promise<boolean>;
  setBackground(id: string, spec: BackgroundSpec | null): Promise<void>;
  setTrackStyle(id: string, style: LyricStyle | undefined): Promise<void>;
}

export type SetLib = (p: Partial<LibState>) => void;
export type GetLib = () => LibState;
