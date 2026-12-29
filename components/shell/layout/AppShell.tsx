"use client";
import "@/lib/native"; // первым: в приложении для Android заменяет недостающие функции браузера
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { listLibraryFonts, useLibrary } from "@/store/library/index";
import { wirePlayer } from "@/store/player/index";
import { wireVinylSound } from "../../player/vinylSound";
import { watchSync } from "@/store/sync";
import { useUI } from "@/store/ui";
import { usePrefs } from "@/store/prefs";
import { useThemeSync } from "../../theme";
import { loadGoogleFont } from "@/lib/fonts/google";
import { wireBack } from "../../ui/backLayers";
import { NavArrows } from "./NavArrows";
import { Sidebar } from "./Sidebar";
import { MiniPlayer } from "../../player/MiniPlayer";
import { SleepTimer } from "../../player/SleepTimer";
import { FullscreenPlayer } from "../../player/FullscreenPlayer";
import { QueuePanel } from "../../player/QueuePanel";
import { Toasts } from "../messages/Toasts";
import { DropZone } from "../commands/DropZone";
import { LeftoversPrompt, LoosePrompt } from "../messages/LoosePrompt";
import { Hotkeys } from "../commands/Hotkeys";
import { Palette } from "../commands/Palette";
import { LibraryGate } from "../start/LibraryGate";
import { Intro } from "../start/Intro";
import { YearInvite } from "../../year/YearInvite";
import { AskCard } from "../../wave/AskCard";
import { WaveTuner } from "../../wave/WaveTuner";
import { watchNewTracks } from "@/lib/wave/scan";
import { LiquidGlass } from "../../glass/LiquidGlass";
import { cloudConfigured } from "@/lib/storage/cloud";
import { useDevices, watchDevices } from "@/store/devices";
import { watchUpdates } from "@/store/update";
import { listenForReport } from "@/lib/report";

listenForReport();
import { DropsPrompt } from "../../devices/DropsPrompt";
import { JoinDevice } from "../../devices/JoinDevice";
import { MoveModal } from "../../devices/MoveModal";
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
  const joining = useDevices((d) => !!d.join);
  const moveOpen = useDevices((d) => d.open);
  // на главной, пока видна её большая таблетка, нижнюю прячем — это был бы повтор
  const dockHidden = heroInView && path === "/";
  useThemeSync();

  // клавиатура открыта (печатают в поле): на телефоне на боку нижняя строка прячется, иначе закрывает поле
  useEffect(() => {
    const text = (t: EventTarget | null) =>
      t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable) || (t instanceof HTMLInputElement && !["checkbox", "radio", "range", "button", "submit", "color", "file"].includes(t.type));
    const on = (e: FocusEvent) => {
      if (text(e.target)) document.documentElement.dataset.typing = "";
    };
    const off = () => delete document.documentElement.dataset.typing;
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
    return () => {
      document.removeEventListener("focusin", on);
      document.removeEventListener("focusout", off);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.glass = glass;
    root.dataset.liquid = liquidKind;
    if (refract) root.dataset.refract = "";
  }, [glass, liquidKind, refract]);

  useEffect(() => {
    wirePlayer();
    useLibrary.getState().init();
    let stopUpdates = () => {};
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      const reg = navigator.serviceWorker.register("/sw.js");
      reg.catch(() => {});
      stopUpdates = watchUpdates(reg);
    }
    const onInstall = (e: Event) => {
      e.preventDefault();
      useUI.setState({ installPrompt: e as Event & { prompt: () => Promise<void> } });
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstall);
      stopUpdates();
    };
  }, []);

  useEffect(() => watchNewTracks(), []);
  useEffect(() => wireBack(), []);
  useEffect(() => watchSync(), []);
  useEffect(() => (cloudConfigured ? watchDevices() : undefined), []);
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

  // страница /receive только запоминает код с QR — она нужна и до выбора библиотеки
  if (status !== "ready")
    return (
      <>
        {path.startsWith("/receive") && children}
        <LibraryGate />
        {joining && <JoinDevice />}
      </>
    );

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
      <DropsPrompt />
      <LeftoversPrompt />
      <Hotkeys />
      <Palette />
      <Toasts />
      <Intro />
      <YearInvite />
      <AskCard />
      <WaveTuner />
      <SleepTimer />
      {joining && <JoinDevice />}
      {moveOpen && <MoveModal />}
      {refract && glass === "liquid" && <LiquidGlass />}
    </div>
  );
}
