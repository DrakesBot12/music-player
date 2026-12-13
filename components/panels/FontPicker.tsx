"use client";
import { useEffect, useState } from "react";
import { BUILTIN_FONTS, GOOGLE_FONTS, fontCss, listSystemFonts, loadGoogleFont } from "@/lib/fonts/google";
import { addLibraryFont, listLibraryFonts, removeLibraryFont, useLibrary, type LibraryFont } from "@/store/library";
import { toast } from "@/store/ui";
import { Icon } from "../ui/Icon";
import s from "./panels.module.css";

type Tab = "google" | "mine" | "system";

/** Выбор шрифта: Google Fonts, свои файлы из папки fonts/, системные шрифты Windows. */
export function FontPicker({
  value,
  onChange,
  weight,
  italic,
  compact = false,
}: {
  value: string;
  onChange: (css: string) => void;
  weight: number;
  italic: boolean;
  compact?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("google");
  const [q, setQ] = useState("");
  const [mine, setMine] = useState<LibraryFont[]>([]);
  const [system, setSystem] = useState<string[] | null>(null);
  const [open, setOpen] = useState(!compact);
  const googleUsed = useLibrary((l) => l.data.googleFonts);

  useEffect(() => {
    if (!open) return;
    if (tab === "google") GOOGLE_FONTS.forEach((f) => loadGoogleFont(f.name));
    if (tab === "mine") listLibraryFonts().then(setMine, () => toast("Папка fonts не прочиталась"));
  }, [tab, open]);

  const pickGoogle = async (name: string) => {
    const r = await loadGoogleFont(name);
    if (r !== "ok") {
      toast(r === "offline" ? "Google Fonts не отвечает — проверьте интернет и попробуйте ещё раз" : `Шрифт «${name}» не нашёлся в Google Fonts`);
      return;
    }
    if (!googleUsed.includes(name))
      useLibrary.getState().updateData((d) => {
        d.googleFonts = [...d.googleFonts, name];
      });
    onChange(fontCss(name));
  };

  const preview = (css: string) => ({ fontFamily: css, fontWeight: weight, fontStyle: italic ? "italic" : undefined });
  const match = (n: string) => n.toLowerCase().includes(q.trim().toLowerCase());
  const label = value ? value.replace(/var\(--font-ui\)/, "Manrope").replace(/var\(--font-narrow\)/, "PT Sans Narrow").replace(/var\(--font-condensed\)/, "Oswald").replace(/'/g, "") : "как в общем стиле";

  if (!open) {
    return (
      <button className="btn small" style={{ width: "100%", justifyContent: "space-between", margin: "4px 0 8px" }} onClick={() => setOpen(true)}>
        <span style={{ fontFamily: value || undefined }}>Шрифт: {label}</span>
        <Icon name="down" size={14} />
      </button>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 }}>
      <div className="row">
        <div className="seg">
          <button className={tab === "google" ? "on" : ""} onClick={() => setTab("google")}>
            Google
          </button>
          <button className={tab === "mine" ? "on" : ""} onClick={() => setTab("mine")}>
            Свои
          </button>
          <button className={tab === "system" ? "on" : ""} onClick={() => setTab("system")}>
            На ПК
          </button>
        </div>
        {compact && (
          <button className="icon-btn" onClick={() => setOpen(false)} title="Свернуть">
            <Icon name="up" size={16} />
          </button>
        )}
      </div>
      <input className="input" placeholder="Поиск или точное имя шрифта Google" value={q} onChange={(e) => setQ(e.target.value)} />

      {tab === "google" && (
        <div className={s.fontList}>
          {compact && (
            <button className={`${s.fontItem} ${!value ? s.on : ""}`} onClick={() => onChange("")}>
              Как в общем стиле <small>сброс</small>
            </button>
          )}
          {BUILTIN_FONTS.filter((f) => match(f.name)).map((f) => (
            <button key={f.css} className={`${s.fontItem} ${value === f.css ? s.on : ""}`} style={preview(f.css)} onClick={() => onChange(f.css)}>
              {f.name} <small>встроенный</small>
            </button>
          ))}
          {GOOGLE_FONTS.filter((f) => match(f.name) || match(f.tag)).map((f) => (
            <button
              key={f.name}
              className={`${s.fontItem} ${value === fontCss(f.name) ? s.on : ""}`}
              style={preview(fontCss(f.name))}
              onClick={() => pickGoogle(f.name)}
            >
              {f.name} <small>{f.tag}</small>
            </button>
          ))}
          {q.trim() && !GOOGLE_FONTS.some((f) => f.name.toLowerCase() === q.trim().toLowerCase()) && (
            <button className={s.fontItem} onClick={() => pickGoogle(q.trim())}>
              Загрузить «{q.trim()}» с Google Fonts <small>по имени</small>
            </button>
          )}
        </div>
      )}

      {tab === "mine" && (
        <>
          <div className={s.fontList}>
            {mine.length === 0 && <div className="muted" style={{ padding: 10, fontSize: 13 }}>Своих шрифтов пока нет. Они хранятся в папке fonts/ библиотеки.</div>}
            {mine.filter((f) => match(f.family)).map((f) => (
              <div key={f.family} className={s.fontRow}>
                <button
                  className={`${s.fontItem} ${value === fontCss(f.family) ? s.on : ""}`}
                  style={preview(fontCss(f.family))}
                  onClick={() => onChange(fontCss(f.family))}
                >
                  {f.family} <small>{f.note}</small>
                </button>
                <button
                  className={s.fontDel}
                  title={`Удалить «${f.family}»`}
                  aria-label={`Удалить шрифт ${f.family}`}
                  onClick={async () => {
                    if (!confirm(`Удалить шрифт «${f.family}» из библиотеки? Тексты с ним перейдут на запасной шрифт.`)) return;
                    try {
                      if (!(await removeLibraryFont(f.family))) return;
                      if (value === fontCss(f.family)) onChange("");
                      setMine(await listLibraryFonts());
                      toast(`Шрифт «${f.family}» удалён`);
                    } catch {
                      toast("Шрифт не удалился");
                    }
                  }}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            ))}
          </div>
          <label className="btn small">
            <Icon name="upload" size={14} /> Добавить .ttf / .otf / .woff2
            <input
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              multiple
              hidden
              onChange={async (e) => {
                const input = e.currentTarget;
                const files = Array.from(input.files ?? []);
                input.value = "";
                if (!files.length) return;
                const before = new Set(mine.map((f) => f.family));
                let list: LibraryFont[];
                try {
                  for (const f of files) await addLibraryFont(f);
                  list = await listLibraryFonts();
                } catch (err) {
                  return toast(`Шрифт не добавился: ${(err as Error).message}`);
                }
                setMine(list);
                const added = list.filter((f) => !before.has(f.family));
                toast(
                  added.length === 1
                    ? `Добавлен «${added[0].family}» (${added[0].note})`
                    : added.length
                      ? `Семейств добавлено: ${added.length}`
                      : `Файлов добавлено: ${files.length}`,
                );
              }}
            />
          </label>
        </>
      )}

      {tab === "system" && (
        <>
          {system === null ? (
            <button
              className="btn small"
              onClick={async () => {
                const list = await listSystemFonts();
                if (!list) toast("Браузер не дал список шрифтов (работает в Chrome/Edge на ПК)");
                setSystem(list ?? []);
              }}
            >
              Показать шрифты компьютера
            </button>
          ) : (
            <div className={s.fontList}>
              {system.filter(match).slice(0, 400).map((name) => (
                <button key={name} className={`${s.fontItem} ${value === fontCss(name) ? s.on : ""}`} style={preview(fontCss(name))} onClick={() => onChange(fontCss(name))}>
                  {name}
                </button>
              ))}
            </div>
          )}
          <div className="muted" style={{ fontSize: 11 }}>Системный шрифт есть только на этом компьютере — на телефоне будет запасной.</div>
        </>
      )}
    </div>
  );
}
