import { writeFile } from "../storage/fs";

/** Копия library.json рядом с ним. Возвращает имя файла. */
export async function backupLibrary(root: FileSystemDirectoryHandle, text: string) {
  const name = `library.json.bak-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`;
  await writeFile(root, name, text);
  return name;
}
