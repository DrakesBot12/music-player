// «Скопировать отчёт» (Настройки → внизу): что Лира сама замечала о сбоях, одним текстом.
// Хранится только в памяти вкладки и никуда не отправляется — человек сам решает, кому его переслать.
import { APP_VERSION } from "./changelog";

const said: string[] = [];
const MAX = 40;
let listening = false;

const show = (v: unknown) => {
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

function keep(kind: string, args: unknown[]) {
  said.push(`${new Date().toLocaleTimeString("ru-RU")} ${kind}: ${args.map(show).join(" ")}`.slice(0, 400));
  if (said.length > MAX) said.shift();
}

/** Слушать предупреждения и сбои с самого запуска */
export function listenForReport() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  for (const k of ["warn", "error"] as const) {
    const orig = console[k].bind(console);
    console[k] = (...args: unknown[]) => {
      keep(k === "warn" ? "предупреждение" : "ошибка", args);
      orig(...args);
    };
  }
  window.addEventListener("error", (e) => keep("сбой", [e.error ?? e.message]));
  window.addEventListener("unhandledrejection", (e) => keep("сбой", [e.reason]));
}

export function makeReport(facts: Record<string, string | number | boolean | null | undefined>) {
  return [
    `Лира ${APP_VERSION}`,
    `Время: ${new Date().toLocaleString("ru-RU")}`,
    `Браузер: ${navigator.userAgent}`,
    ...Object.entries(facts).map(([k, v]) => `${k}: ${v ?? "—"}`),
    "",
    said.length ? "Что Лира замечала:" : "Сбоев Лира не замечала",
    ...said,
  ].join("\n");
}

/** В буфер обмена; где запрещено (старые WebView) — через выделенный текст */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    t.style.position = "fixed";
    t.style.opacity = "0";
    document.body.append(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    return ok;
  }
}
