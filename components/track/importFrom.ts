import { toast } from "@/store/ui";
import { useLibrary } from "@/store/library";

type Picked = { file: File; path: string }[];

/** Выбранные или перетащенные файлы → импорт. Любая ошибка видна пользователю, а не теряется. */
export async function importFrom(load: (onError: (msg: string) => void) => Promise<Picked>): Promise<boolean> {
  let failed = false;
  try {
    const files = await load((msg) => {
      failed = true;
      toast(msg, undefined, 7000);
    });
    if (failed && !files.length) return false;
    await useLibrary.getState().importFiles(files);
    return true;
  } catch (e) {
    toast(`Не получилось добавить: ${(e as Error).message}`);
    return false;
  }
}
