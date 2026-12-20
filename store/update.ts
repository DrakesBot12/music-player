"use client";
// Вышла новая версия: говорим и ждём, когда человек сам нажмёт «Обновить». Музыку не обрываем.
import { APP_VERSION } from "@/lib/changelog";
import { toast } from "./ui";

const HOUR = 3600_000;
let told = "";

async function check(reg: Promise<ServiceWorkerRegistration>) {
  reg.then((r) => r.update()).catch(() => {});
  const text = await fetch("/sw.js", { cache: "no-store" })
    .then((r) => (r.ok ? r.text() : ""))
    .catch(() => "");
  const ver = /const APP = "([\d.]+)"/.exec(text)?.[1];
  if (!ver || ver === APP_VERSION || ver === told) return;
  told = ver;
  toast(`Вышла Лира ${ver}. Обновится сама при следующем запуске`, "download", 24 * HOUR, { label: "Обновить", run: () => location.reload() });
}

/** Проверять вскоре после запуска, раз в час и когда возвращаются в Лиру */
export function watchUpdates(reg: Promise<ServiceWorkerRegistration>) {
  const look = () => document.visibilityState === "visible" && void check(reg);
  const timer = setInterval(look, HOUR);
  const first = setTimeout(look, 30_000);
  document.addEventListener("visibilitychange", look);
  return () => {
    clearInterval(timer);
    clearTimeout(first);
    document.removeEventListener("visibilitychange", look);
  };
}
