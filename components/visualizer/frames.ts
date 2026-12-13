"use client";
// Кадры живого фона для стекла поверх него.

/** Кадры меша для стекла поверх него: после каждого кадра холст меша отдаётся подписчикам
 *  (его можно скопировать только сразу после отрисовки, пока браузер не вывел кадр). */
type MeshTap = (canvas: HTMLCanvasElement) => void;
export const taps = new Map<string, Set<MeshTap>>();
export const wantFrame = new Set<string>();
/** Разбудить цикл меша: на паузе и за краем экрана он спит */
export const wakers = new Map<string, () => void>();
export function onMeshFrame(id: string, fn: MeshTap): () => void {
  let set = taps.get(id);
  if (!set) taps.set(id, (set = new Set()));
  set.add(fn);
  requestMeshFrame(id);
  return () => {
    set!.delete(fn);
  };
}
/** Попросить меш отрисовать кадр, даже если он на паузе (стеклу нужен свежий фон). */
export function requestMeshFrame(id: string) {
  wantFrame.add(id);
  wakers.get(id)?.();
}
