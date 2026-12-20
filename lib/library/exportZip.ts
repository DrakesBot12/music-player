import { listEntries } from "../storage/fs";
import { SYNC_JSON } from "../sync/file";

/**
 * Вся библиотека в zip — чтобы перенести на телефон. Архив собирается потоком
 * (аудит D-04): где можно — сразу в файл на диске, иначе кусками в Blob,
 * без второй полной копии в памяти и без замирания интерфейса.
 * Возвращает, куда сохранили; false — передумали. started зовём, когда сборка началась.
 */
export async function exportZip(root: FileSystemDirectoryHandle, started: () => void): Promise<"disk" | "download" | false> {
  const NAME = "Лира-библиотека.zip";
  type Picker = (o: object) => Promise<FileSystemFileHandle>;
  const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;
  let out: FileSystemWritableFileStream | null = null;
  if (picker) {
    try {
      const h = await picker({ suggestedName: NAME, types: [{ description: "Архив zip", accept: { "application/zip": [".zip"] } }] });
      out = await h.createWritable();
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return false; // передумали
    }
  }
  started();
  const parts: BlobPart[] = [];
  let writes: Promise<void> = Promise.resolve();
  try {
    const { Zip, ZipPassThrough } = await import("fflate");
    let finish!: () => void;
    let failZip!: (e: unknown) => void;
    const done = new Promise<void>((res, rej) => {
      finish = res;
      failZip = rej;
    });
    const zip = new Zip((err, chunk, final) => {
      if (err) return failZip(err);
      if (out) {
        const w = out;
        writes = writes.then(() => w.write(chunk as Uint8Array<ArrayBuffer>));
      } else parts.push(chunk as Uint8Array<ArrayBuffer>);
      if (final) writes.then(finish, failZip);
    });
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for (const e of await listEntries(dir)) {
        if (e.name === SYNC_JSON) continue; // ключ синхронизации — только для своих устройств
        if (e.kind === "file") {
          const f = await (e as FileSystemFileHandle).getFile();
          const entry = new ZipPassThrough(prefix + e.name);
          zip.add(entry);
          const reader = f.stream().getReader();
          for (;;) {
            const { value, done: end } = await reader.read();
            if (end) break;
            entry.push(value, false);
            await writes; // не читаем быстрее, чем пишется на диск
          }
          entry.push(new Uint8Array(0), true);
          await writes;
        } else await walk(e as FileSystemDirectoryHandle, `${prefix}${e.name}/`);
      }
    };
    await walk(root, "");
    zip.end();
    await done;
    if (out) await out.close();
    else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(parts, { type: "application/zip" }));
      a.download = NAME;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
  } catch (e) {
    await out?.abort().catch(() => {});
    throw e;
  }
  return out ? "disk" : "download";
}
