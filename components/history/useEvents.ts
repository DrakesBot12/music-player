"use client";
import { useEffect, useState } from "react";
import { readStats } from "@/lib/stats/base";
import type { StatEvent } from "@/lib/stats/events";

/** Весь журнал открытой библиотеки; пока читается — undefined. */
export function useEvents(from = 0): StatEvent[] | undefined {
  const [events, setEvents] = useState<StatEvent[]>();
  useEffect(() => {
    let alive = true;
    readStats(from).then(
      (e) => alive && setEvents(e),
      (e) => {
        console.warn("Статистика не прочиталась", e);
        if (alive) setEvents([]);
      },
    );
    return () => {
      alive = false;
    };
  }, [from]);
  return events;
}
