"use client";
import { useState } from "react";
import type { BratOptions, LyricStyle, Track } from "@/lib/types";
import { primaryArtist, resolveStyle } from "@/lib/defaults";
import { useLibrary } from "@/store/library";
import { Seg } from "./controls";

export type Scope = "track" | "artist" | "all";

/** Слой оформления, который сейчас правят: этот трек, исполнитель или все треки */
export function useStyleLayer(track: Track, start: Scope = "track") {
  const data = useLibrary((l) => l.data);
  const [scope, setScope] = useState<Scope>(start);
  const eff = resolveStyle(track, data);
  const artistKey = primaryArtist(track.artist);
  const lib = useLibrary.getState();
  const layer: LyricStyle =
    (scope === "track" ? track.style : scope === "artist" ? data.artistStyles[artistKey] : data.settings.defaultStyle) ?? {};

  const writeLayer = (next: LyricStyle | undefined) => {
    if (scope === "track") lib.setTrackStyle(track.id, next);
    else
      lib.updateData((d) => {
        if (scope === "artist") {
          if (next) d.artistStyles[artistKey] = next;
          else delete d.artistStyles[artistKey];
        } else d.settings.defaultStyle = next ?? {};
      });
  };
  const patch = (p: Partial<LyricStyle>) => writeLayer({ ...layer, ...p });
  const patchBrat = (p: Partial<BratOptions>) => patch({ brat: { ...layer.brat, ...p } as BratOptions });
  return { scope, setScope, eff, layer, writeLayer, patch, patchBrat };
}

export function ScopeSeg({ scope, onChange, artist }: { scope: Scope; onChange: (s: Scope) => void; artist: string }) {
  return (
    <>
      <Seg<Scope>
        value={scope}
        onChange={onChange}
        options={[
          ["track", "Этот трек"],
          ["artist", "Исполнитель"],
          ["all", "Для всех"],
        ]}
      />
      <div className="muted" style={{ fontSize: 12 }}>
        {scope === "track"
          ? "Только этот трек."
          : scope === "artist"
            ? `Все треки «${artist.split(",")[0]}», у которых не выбрано своё.`
            : "Все треки, у которых не выбрано своё или для исполнителя."}
      </div>
    </>
  );
}
