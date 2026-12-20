"use client";
import "@/lib/native"; // первым: в приложении для Android заменяет недостающие функции браузера
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { listLibraryFonts, useLibrary } from "@/store/library";
import { wirePlayer } from "@/store/player";
import { wireVinylSound } from "../player/vinylSound";
import { watchSync } from "@/store/sync";
import { useUI } from "@/store/ui";
import { usePrefs } from "@/store/prefs";
import { useThemeSync } from "../theme";
import { loadGoogleFont } from "@/lib/fonts/google";
import { wireBack } from "../ui/backLayers";
import { NavArrows } from "./NavArrows";
import { Sidebar } from "./Sidebar";
import { MiniPlayer } from "../player/MiniPlayer";
import { SleepTimer } from "../player/SleepTimer";
import { FullscreenPlayer } from "../player/FullscreenPlayer";
import { QueuePanel } from "../player/QueuePanel";
import { Toasts } from "./Toasts";
import { DropZone } from "./DropZone";
import { LeftoversPrompt, LoosePrompt } from "./LoosePrompt";
import { Hotkeys } from "./Hotkeys";
import { Palette } from "./Palette";
import { LibraryGate } from "./LibraryGate";
import { Intro } from "./Intro";
import { YearInvite } from "../year/YearInvite";
import { AskCard } from "../wave/AskCard";
import { WaveTuner } from "../wave/WaveTuner";
import { watchNewTracks } from "@/lib/wave/scan";
import { LiquidGlass } from "../glass/LiquidGlass";
import s from "./shell.module.css";

interface LaunchParams {
  files: FileSystemFileHandle[];
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const status = useLibrary((st) => st.status);
  const fullscreen = useUI((u) => u.fullscreen);
  const collapsed = usePrefs((p) => p.sidebarCollapsed);
  const glass = usePrefs((p) => p.glass);
  const liquidKind = usePrefs((p) => p.liquidKind);
  // преломление «жидкого стекла» (SVG-фильтр в backdrop-filter) умеют только Chrome и Edge
  const [refract] = useState(() => typeof window !== "undefined" && "chrome" in window);
  const heroInView = useUI((u) => u.heroInView);
  const path = usePathname();
  // на главной, пока видна её большая таблетка, нижнюю прячем — это был бы повтор
  // приём музыки с другого устройства: своя страница без плеера и без открытой библиотеки
  const receiving = path.startsWith("/receive");
  const dockHidden = heroInView && path === "/";
  useThemeSync();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.glass = glass;
    root.dataset.liquid = liquidKind;
    if (refract) root.dataset.refract = "";
  }, [glass, liquidKind, refract]);

  useEffect(() => {
    if (!receiving) {
      wirePlayer();
      useLibrary.getState().init();
    }
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onInstall = (e: Event) => {
      e.preventDefault();
      useUI.setState({ installPrompt: e as Event & { prompt: () => Promise<void> } });
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => window.removeEventListener("beforeinstallprompt", onInstall);
  }, [receiving]);

  useEffect(() => watchNewTracks(), []);
  useEffect(() => wireBack(), []);
  useEffect(() => (receiving ? undefined : watchSync()), [receiving]);
  useEffect(() => wireVinylSound(), []);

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

  if (receiving) return children;
  if (status !== "ready") return <LibraryGate />;

  return (
    <div
      className={s.app}
      data-fullscreen={fullscreen || undefined}
      data-collapsed={collapsed || undefined}
      data-dock-hidden={dockHidden || undefined}
    >
      <Sidebar />
      <main className={s.main} id="main-scroll" inert={fullscreen}>
        <NavArrows />
        {children}
      </main>
      <div className={s.plate} id="dock-plate" aria-hidden>
        {/* кромка плашки, пока она капля: рамка блока контуру не подходит */}
        <svg>
          <path />
        </svg>
      </div>
      <MiniPlayer />
      <QueuePanel />
      <FullscreenPlayer />
      <DropZone />
      <LoosePrompt />
      <LeftoversPrompt />
      <Hotkeys />
      <Palette />
      <Toasts />
      <Intro />
      <YearInvite />
      <AskCard />
      <WaveTuner />
      <SleepTimer />
      {refract && glass === "liquid" && <LiquidGlass />}
    </div>
  );
}
