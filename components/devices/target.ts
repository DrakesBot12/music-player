// Куда складывать принятое: папка устройства или хранилище внутри браузера.
import { LIBRARY_JSON } from "@/lib/library/scan";
import { listEntries } from "@/lib/storage/fs";

export interface Target {
  kind: "disk" | "browser";
  handle: FileSystemDirectoryHandle;
}

export async function pickFolder(): Promise<Target> {
  const dir = await window.showDirectoryPicker({ id: "msc-library", mode: "readwrite" });
  const names = (await listEntries(dir)).map((e) => e.name);
  // В папке лежит чужое («Music» с другими альбомами) — не смешиваем, заводим свою внутри.
  const own = !names.length || names.includes(LIBRARY_JSON) || names.includes("lira-transfer.json");
  return { kind: "disk", handle: own ? dir : await dir.getDirectoryHandle("Лира", { create: true }) };
}

export async function pickInside(): Promise<Target> {
  const opfs = await navigator.storage.getDirectory();
  await navigator.storage.persist?.().catch(() => false);
  return { kind: "browser", handle: await opfs.getDirectoryHandle("library", { create: true }) };
}
