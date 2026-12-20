// Как это устройство называется для других своих устройств.
import { deviceName } from "../native";

export interface Device {
  id: string;
  name: string;
  /** Телефон или планшет */
  phone: boolean;
}
/** Запись в общем списке: когда видели; gone — отключили */
export interface Known extends Device {
  at: number;
  gone?: true;
  /** Открытый ключ: по нему запечатывают письма этому устройству (identity.ts) */
  pub?: string;
}
export type DeviceList = Record<string, Known>;

const KEY = "lira:device";
let own = "";

export function me(): Device {
  if (!own) {
    own = crypto.randomUUID();
    try {
      own = localStorage.getItem(KEY) ?? own;
      localStorage.setItem(KEY, own);
    } catch {
      // без памяти — новое имя на каждый запуск
    }
  }
  const phone = matchMedia("(pointer: coarse)").matches;
  const ua = navigator.userAgent;
  const name = deviceName() || (/iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : phone ? "Телефон" : /Mac OS/.test(ua) ? "Mac" : "Компьютер");
  return { id: own, name, phone };
}

const DAY = 86400_000;
/** Список всех: у каждого устройства своя последняя запись. Себя отмечаем раз в день, чтобы не писать зря. */
export function mergeDevices(mine: DeviceList, theirs: DeviceList, pub?: string, now = Date.now()): DeviceList {
  const self = me();
  const all: DeviceList = { ...theirs };
  for (const [id, d] of Object.entries(mine)) if (!all[id] || d.at > all[id].at) all[id] = d;
  const was = all[self.id];
  if (!was || was.gone || was.name !== self.name || (pub && was.pub !== pub) || now - was.at > DAY) all[self.id] = { ...self, at: now, ...(pub ? { pub } : was?.pub ? { pub: was.pub } : null) };
  return Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1)));
}
