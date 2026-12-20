// Отключили потерянный телефон: остальные переезжают на новый ключ. Под старым ключом остаётся записка,
// где новый ключ запечатан отдельно для каждого, кто остался. Отключённому вскрыть нечего.
import { openFrom, sealFor } from "../devices/identity";
import { me, type DeviceList, type Known } from "../devices/me";
import { isKey, readBox, writeBox } from "./box";

const NOTE = "lira-moved";
interface Moved {
  by: string;
  to: Record<string, string>;
}

/** false — кто-то из своих переехал раньше */
export async function leaveNote(oldKey: string, key: string, rest: Known[]): Promise<boolean> {
  const to: Moved["to"] = {};
  for (const d of rest) if (d.pub) to[d.id] = await sealFor(d.pub, key);
  return (await writeBox(oldKey, 0, { by: me().id, to } satisfies Moved, NOTE)) != null;
}

/** null — никто не переезжал; key: null — нас в новый набор не взяли; by — чьё это решение */
export async function readNote(oldKey: string, known: DeviceList): Promise<{ key: string | null; by: string } | null> {
  const note = (await readBox(oldKey, 0, NOTE))?.value as Partial<Moved> | undefined;
  if (!note?.by || !note.to) return null;
  const who = known[note.by];
  const sealed = note.to[me().id];
  // ключ берём только от того, кого знали и раньше: записку мог подделать и отключённый
  const key = who?.pub && sealed ? await openFrom(who.pub, sealed).catch(() => null) : null;
  return { key: isKey(key) ? key : null, by: who?.name ?? "другого устройства" };
}
