// Типы для API, которых ещё нет в lib.dom TypeScript.

interface FileSystemHandlePermissionDescriptor {
  mode?: "read" | "readwrite";
}

interface FileSystemHandle {
  queryPermission(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
  requestPermission(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
}

interface DirectoryPickerOptions {
  id?: string;
  mode?: "read" | "readwrite";
  startIn?: string | FileSystemHandle;
}

interface FontData {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
}

interface Window {
  showDirectoryPicker(options?: DirectoryPickerOptions): Promise<FileSystemDirectoryHandle>;
  queryLocalFonts?: () => Promise<FontData[]>;
  YT?: YTNamespace;
  onYouTubeIframeAPIReady?: () => void;
}

interface DataTransferItem {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
}

interface MediaSession {
  setActionHandler(action: MediaSessionAction | "like" | "dislike", handler: MediaSessionActionHandler | null): void;
}

// Минимум YouTube IFrame API, который нам нужен.
interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  mute(): void;
  destroy(): void;
  /** Недокументированный, но рабочий способ выгрузить субтитры */
  unloadModule?(name: string): void;
  setOption?(module: string, option: string, value: unknown): void;
}
interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    opts: {
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayer }) => void;
        onStateChange?: (e: { data: number; target: YTPlayer }) => void;
        onError?: (e: { data: number; target: YTPlayer }) => void;
      };
    },
  ) => YTPlayer;
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number; UNSTARTED?: number };
}
