"use client";
import { useEffect } from "react";
import { listLibraryFonts, useLibrary } from "@/store/library";
import { wirePlayer } from "@/store/player";
import { useUI } from "@/store/ui";
import { loadGoogleFont } from "@/lib/fonts";
import { Sidebar } from "./Sidebar";
import { MiniPlayer } from "../player/MiniPlayer";
import { FullscreenPlayer } from "../player/FullscreenPlayer";
import { QueuePanel } from "../player/QueuePanel";
import { Toasts } from "./Toasts";
import { DropZone } from "./DropZone";
import { LeftoversPrompt, LoosePrompt } from "./LoosePrompt";
import { VersionBadge } from "./WhatsNew";
import { Hotkeys } from "./Hotkeys";
import { LibraryGate } from "./LibraryGate";
import s from "./shell.module.css";

interface LaunchParams {
  files: FileSystemFileHandle[];
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const status = useLibrary((st) => st.status);
  const fullscreen = useUI((u) => u.fullscreen);

  useEffect(() => {
    wirePlayer();
    useLibrary.getState().init();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onInstall = (e: Event) => {
      e.preventDefault();
      useUI.setState({ installPrompt: e as Event & { prompt: () => Promise<void> } });
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => window.removeEventListener("beforeinstallprompt", onInstall);
  }, []);

  // Когда библиотека открыта: свои и выбранные Google-шрифты, файлы из «Открыть с помощью».
  useEffect(() => {
    if (status !== "ready") return;
    listLibraryFonts().catch(() => {});
    useLibrary.getState().data.googleFonts.forEach(loadGoogleFont);
    const lq = (window as unknown as { launchQueue?: { setConsumer(fn: (p: LaunchParams) => void): void } }).launchQueue;
    lq?.setConsumer(async (params) => {
      if (!params.files?.length) return;
      const files = await Promise.all(params.files.map(async (h) => ({ file: await h.getFile(), path: h.name })));
      await useLibrary.getState().importFiles(files);
    });
  }, [status]);

  if (status !== "ready") return <LibraryGate />;

  return (
    <div className={s.app} data-fullscreen={fullscreen || undefined}>
      <Sidebar />
      <main className={s.main} id="main-scroll">
        <VersionBadge />
        {children}
      </main>
      <MiniPlayer />
      <QueuePanel />
      <FullscreenPlayer />
      <DropZone />
      <LoosePrompt />
      <LeftoversPrompt />
      <Hotkeys />
      <Toasts />
    </div>
  );
}
