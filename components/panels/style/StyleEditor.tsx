"use client";
import { useEffect, useState } from "react";
import type { LyricStyle, StylePreset, Track } from "@/lib/types";
import { splitStyle, withText } from "@/lib/defaults";
import { PRESET_GOOGLE_FONTS } from "@/lib/lyrics/presets";
import { loadGoogleFont } from "@/lib/fonts/google";
import { sanitizeOverrides, sanitizeStyle } from "@/lib/library/meta";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { Icon } from "../../ui/Icon";
import { PanelReset, Seg, Section } from "../controls";
import { ScopeSeg, useStyleLayer } from "../useStyleLayer";
import s from "../panels.module.css";
import { Basic } from "./Basic";
import { Advanced } from "./Advanced";

export function StyleEditor({ track }: { track: Track }) {
  const data = useLibrary((l) => l.data);
  const [mode, setMode] = useState<"basic" | "advanced">("basic");
  const { scope, setScope, eff, layer, writeLayer, patch, patchBrat } = useStyleLayer(track);
  const lib = useLibrary.getState();

  useEffect(() => {
    PRESET_GOOGLE_FONTS.forEach(loadGoogleFont);
  }, []);

  const applyPreset = (st: LyricStyle) => {
    // готовый стиль меняет только текст; вид (классический или brat) — тот, что на экране
    writeLayer({ ...withText(layer, st), ...(layer.display ? { display: layer.display } : {}) });
    toast("Стиль применён");
  };

  const savePreset = () => {
    const name = prompt("Название стиля", `Мой стиль ${data.presets.length + 1}`);
    if (!name) return;
    const p: StylePreset = { id: crypto.randomUUID(), name, style: splitStyle(layer).text };
    lib.updateData((d) => {
      d.presets.push(p);
    });
    toast("Стиль сохранён");
  };

  const exportStyle = () => {
    const blob = new Blob([JSON.stringify({ msc: "style", style: splitStyle(layer).text, overrides: scope === "track" ? track.overrides : undefined }, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `стиль — ${track.title}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const importStyle = async (file?: File) => {
    if (!file) return;
    try {
      // чужой файл: берём только известные поля с допустимыми значениями
      const json = JSON.parse(await file.text());
      const style = sanitizeStyle(json?.style);
      if (!style) throw new Error();
      writeLayer(withText(layer, style));
      const overrides = sanitizeOverrides(json.overrides);
      if (scope === "track" && overrides) void lib.updateTrack(track.id, { overrides });
      toast("Стиль загружен");
    } catch {
      toast("Это не файл стиля");
    }
  };

  const styled = Object.values({ ...track.overrides?.lines, ...track.overrides?.words }).length > 0;
  const reset = () => {
    const kept = splitStyle(layer).rest;
    const rest = Object.keys(kept).length ? kept : undefined;
    if (scope === "track")
      // стили строк и слов и режим подсветки хранятся в треке отдельно от стиля
      void lib.updateTrack(track.id, { style: rest, overrides: undefined, lyricsMode: track.lyricsMode === "word" ? "line" : track.lyricsMode });
    else writeLayer(rest);
    toast("Оформление текста сброшено");
  };

  return (
    <>
      <PanelReset
        onClick={reset}
        off={!Object.keys(splitStyle(layer).text).length && !(scope === "track" && (styled || track.lyricsMode === "word"))}
        title="Вернуть шрифт, цвета и стили отдельных строк и слов. Фон и звук останутся"
      />
      <div className={s.block}>
        <ScopeSeg scope={scope} onChange={setScope} artist={track.artist} />
        <Seg
          value={mode}
          onChange={setMode}
          options={[
            ["basic", "Обычный"],
            ["advanced", "Расширенный"],
          ]}
        />
      </div>

      {mode === "basic" ? (
        <Basic track={track} eff={eff} layer={layer} patch={patch} patchBrat={patchBrat} applyPreset={applyPreset} savePreset={savePreset} />
      ) : (
        <Advanced track={track} eff={eff} patch={patch} scope={scope} />
      )}

      <Section>Файл стиля</Section>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn small" onClick={exportStyle}>
          <Icon name="download" size={14} /> Экспорт
        </button>
        <label className="btn small">
          <Icon name="upload" size={14} /> Импорт
          <input type="file" accept="application/json,.json" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              void importStyle(f);
            }} />
        </label>
      </div>
    </>
  );
}
