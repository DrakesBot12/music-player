// Что перетащили или выбрали: папки, файлы и архивы — в плоский список файлов.
import { AUDIO_EXT, IMAGE_EXT, LYRICS_EXT, VIDEO_EXT, extOf } from "../storage/fs";

/** Собрать файлы из перетаскивания: поддерживаются и папки. */
export async function collectDropped(dt: DataTransfer, onError?: (msg: string) => void): Promise<{ file: File; path: string }[]> {
  const out: { file: File; path: string }[] = [];
  const items = Array.from(dt.items).filter((i) => i.kind === "file");
  const handles = await Promise.all(items.map((i) => i.getAsFileSystemHandle?.() ?? Promise.resolve(null)));
  if (handles.some(Boolean)) {
    for (const h of handles) if (h) await walkHandle(h, "", out);
    return expandZips(out, onError);
  }
  // Запасной путь: webkitGetAsEntry
  const entries = items.map((i) => i.webkitGetAsEntry()).filter(Boolean) as FileSystemEntry[];
  for (const e of entries) await walkEntry(e, "", out);
  return expandZips(out, onError);
}

async function walkHandle(h: FileSystemHandle, prefix: string, out: { file: File; path: string }[]) {
  if (h.kind === "file") {
    out.push({ file: await (h as FileSystemFileHandle).getFile(), path: prefix + h.name });
  } else {
    for await (const c of (h as FileSystemDirectoryHandle).values()) await walkHandle(c, `${prefix}${h.name}/`, out);
  }
}

function walkEntry(e: FileSystemEntry, prefix: string, out: { file: File; path: string }[]): Promise<void> {
  return new Promise((resolve) => {
    if (e.isFile) {
      (e as FileSystemFileEntry).file(
        (f) => {
          out.push({ file: f, path: prefix + f.name });
          resolve();
        },
        () => resolve(),
      );
    } else {
      const reader = (e as FileSystemDirectoryEntry).createReader();
      const all: FileSystemEntry[] = [];
      const read = () =>
        reader.readEntries(async (batch) => {
          if (!batch.length) {
            for (const c of all) await walkEntry(c, `${prefix}${e.name}/`, out);
            resolve();
          } else {
            all.push(...batch);
            read();
          }
        }, () => resolve());
      read();
    }
  });
}

/** Файлы из <input webkitdirectory> или обычного выбора. */
export function fromFileList(list: FileList | File[]): { file: File; path: string }[] {
  return Array.from(list).map((f) => ({ file: f, path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name }));
}

/** Распакованное держим в памяти — больше этого вкладка может не пережить. */
const ZIP_MAX = 2 * 1024 ** 3;
const ZIP_EXT = new Set([...AUDIO_EXT, ...IMAGE_EXT, ...VIDEO_EXT, ...LYRICS_EXT, "txt", "json"]);

/** Архивы → их файлы. Битый или слишком большой архив пропускаем и говорим об этом через onError. */
export async function expandZips(files: { file: File; path: string }[], onError?: (msg: string) => void) {
  const out: { file: File; path: string }[] = [];
  for (const f of files) {
    if (extOf(f.file.name) !== "zip") {
      out.push(f);
      continue;
    }
    let data: Record<string, Uint8Array>;
    try {
      const { unzipSync } = await import("fflate");
      let total = 0;
      data = unzipSync(new Uint8Array(await f.file.arrayBuffer()), {
        filter: (x) => {
          if (!ZIP_EXT.has(extOf(x.name)) || x.name.startsWith("__MACOSX/")) return false;
          total += x.originalSize;
          if (total > ZIP_MAX) throw new Error("TOO_BIG");
          return true;
        },
      });
    } catch (e) {
      console.warn("zip", f.file.name, e);
      onError?.(
        (e as Error).message === "TOO_BIG"
          ? `«${f.file.name}» слишком большой — распакуйте его и добавьте папкой`
          : `«${f.file.name}» не открылся — архив повреждён или слишком большой`,
      );
      continue;
    }
    for (const [p, bytes] of Object.entries(data)) {
      if (p.endsWith("/") || !bytes.length) continue;
      const name = p.split("/").pop()!;
      out.push({ file: new File([bytes as BlobPart], name), path: `${f.file.name}/${p}` });
    }
  }
  return out;
}
