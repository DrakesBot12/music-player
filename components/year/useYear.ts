"use client";
import { useEffect, useState } from "react";
import { readStats } from "@/lib/stats/base";
import { demoEvents, summarize, type YearStats } from "@/lib/stats/year";
import { drawYear } from "@/lib/stats/yearImage";
import { getCoverUrl, getTrackPalette, useLibrary } from "@/store/library";
import { toast } from "@/store/ui";

/** Итоги года: undefined — считаем, null — слушали слишком мало. */
export function useYear(year: number, demo = false): YearStats | null | undefined {
  const tracks = useLibrary((l) => l.tracks);
  const [got, setGot] = useState<{ key: string; y: YearStats | null } | null>(null);
  const key = `${year}|${demo ? tracks.length : ""}`;
  useEffect(() => {
    let alive = true;
    const DAY = 86_400_000;
    // с запасом в день: год считаем по местному времени каждого события
    const events = demo ? Promise.resolve(demoEvents(tracks, year)) : readStats(Date.UTC(year, 0, 1) - DAY, Date.UTC(year + 1, 0, 1) + DAY);
    events
      .then((e) => summarize(e, year))
      .catch((e) => {
        console.warn("Итоги не посчитались", e);
        return null;
      })
      .then((y) => alive && setGot({ key, y }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return got?.key === key ? got.y : undefined;
}

export async function yearImage(y: YearStats, demo: boolean): Promise<Blob> {
  const t = useLibrary.getState().byId[y.tracks[0].id];
  const [url, colors] = t ? await Promise.all([getCoverUrl(t), getTrackPalette(t)]) : [null, ["#f02acb", "#8b35d6"]];
  return drawYear(y, url, colors, demo);
}

export async function saveYearImage(y: YearStats, demo: boolean) {
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await yearImage(y, demo));
    a.download = `Лира — итоги ${y.year}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) {
    toast(`Картинка не сохранилась: ${(e as Error).message}`);
  }
}
