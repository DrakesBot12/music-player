"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useLibrary } from "@/store/library";
import { EQ_FREQS, EQ_PRESETS } from "@/lib/defaults";
import { pingTranscriber } from "@/lib/transcribe";
import { listEntries } from "@/lib/storage/fs";
import { toast, useUI } from "@/store/ui";
import { Color, Field, Seg, Slider, Switch, Section } from "@/components/panels/controls";
import { usePrefs, type Glass, type LiquidKind, type ThemeMode } from "@/store/prefs";
import { BRAND } from "@/lib/brand";
import { Icon } from "@/components/ui/Icon";
import { DuplicatesButton } from "@/components/track/DuplicatesButton";
import { VersionLine } from "@/components/shell/WhatsNew";
import s from "./settings.module.css";
import { nTracks } from "@/lib/plural";

export default function SettingsPage() {
  const st = useLibrary((l) => l.data.settings);
  const kind = useLibrary((l) => l.kind);
  const root = useLibrary((l) => l.root);
  const count = useLibrary((l) => l.tracks.length);
  const isAdmin = useLibrary((l) => l.isAdmin);
  const lib = useLibrary.getState();
  const [helper, setHelper] = useState<string>("проверяю…");
  const [zipping, setZipping] = useState(false);
  const installEvt = useUI((u) => u.installPrompt);
  const glass = usePrefs((p) => p.glass);
  const liquidKind = usePrefs((p) => p.liquidKind);
  const collapsed = usePrefs((p) => p.sidebarCollapsed);
  const themeMode = usePrefs((p) => p.themeMode);
  const themeColor = usePrefs((p) => p.themeColor);
  // поле HEX — своё состояние, чтобы можно было стереть и набрать цвет заново
  const [hex, setHex] = useState(themeColor);
  const [hexFor, setHexFor] = useState(themeColor);
  if (hexFor !== themeColor) {
    setHexFor(themeColor);
    setHex(themeColor);
  }

  const set = (fn: (d: typeof st) => void) =>
    lib.updateData((d) => {
      fn(d.settings);
    });

  useEffect(() => {
    pingTranscriber(st.transcriberUrl).then((r) =>
      setHelper(r.ok ? `на связи (${r.model}, ${r.device === "cuda" ? "видеокарта" : "процессор"})` : "не запущен"),
    );
  }, [st.transcriberUrl]);


  /** Вся библиотека в zip — чтобы перенести на телефон. */
  const exportZip = async () => {
    if (!root) return;
    setZipping(true);
    try {
      const files: Record<string, Uint8Array> = {};
      const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
        for (const e of await listEntries(dir)) {
          if (e.kind === "file") {
            const f = await (e as FileSystemFileHandle).getFile();
            files[prefix + e.name] = new Uint8Array(await f.arrayBuffer());
          } else await walk(e as FileSystemDirectoryHandle, `${prefix}${e.name}/`);
        }
      };
      await walk(root, "");
      const { zipSync } = await import("fflate");
      const zip = zipSync(files, { level: 0 });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([zip as BlobPart], { type: "application/zip" }));
      a.download = "Лира-библиотека.zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      toast(`Не получилось: ${(e as Error).message}`);
    } finally {
      setZipping(false);
    }
  };

  return (
    <div className="page fade-in" style={{ maxWidth: 820 }}>
      <h1>Настройки</h1>

      <Section>Вид</Section>
      <Field label="Цвет сайта" hint="Акцент, фон, зарево, логотип и иконка вкладки. «Из обложки» — цвет играющего трека, без трека — фирменный">
        <Seg<ThemeMode>
          value={themeMode}
          options={[
            ["brand", "Фирменный"],
            ["cover", "Из обложки"],
            ["custom", "Свой цвет"],
          ]}
          onChange={(v) => usePrefs.getState().setThemeMode(v)}
        />
      </Field>
      {themeMode === "custom" && (
        <Field label="Свой цвет" hint="Серый цвет делает сайт серо-белым">
          <Color
            value={hex}
            onChange={(v) => {
              setHex(v);
              usePrefs.getState().setThemeColor(v);
            }}
          />
          {themeColor !== BRAND.pink && (
            <button className="btn small ghost" onClick={() => usePrefs.getState().setThemeColor(BRAND.pink)}>
              Сбросить
            </button>
          )}
        </Field>
      )}
      <Field label="Стекло" hint="Плеер, меню, панели и окна. «Жидкое» — как толстое стекло: края преломляют то, что под ними, с бликами и радужной кромкой (преломление — в Chrome и Edge). «Без стекла» — легче для слабых устройств">
        <Seg<Glass>
          value={glass}
          options={[
            ["frosted", "Матовое"],
            ["liquid", "Жидкое"],
            ["off", "Без стекла"],
          ]}
          onChange={(v) => usePrefs.getState().setGlass(v)}
        />
      </Field>
      {glass === "liquid" && (
        <Field label="Жидкое стекло" hint="Матовое — размывает то, что под ним; прозрачное — почти чистое стекло; тёмное — приглушает фон">
          <Seg<LiquidKind>
            value={liquidKind}
            options={[
              ["frosted", "Матовое"],
              ["clear", "Прозрачное"],
              ["dark", "Тёмное"],
            ]}
            onChange={(v) => usePrefs.getState().setLiquidKind(v)}
          />
        </Field>
      )}
      <Field label="Узкая панель" hint="Только значки; подписи — при наведении">
        <Switch value={collapsed} onChange={(v) => usePrefs.getState().setSidebarCollapsed(v)} />
      </Field>
      <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>Настройки вида — для этого устройства.</p>

      <Section>Воспроизведение</Section>
      <Field label="Пауза между треками">
        <Slider value={st.gapSeconds} min={0} max={3} step={0.1} onChange={(v) => set((x) => (x.gapSeconds = v))} format={(v) => `${v.toFixed(1)} с`} />
      </Field>
      <Field label="Кроссфейд" hint="Плавный переход: конец трека затихает, следующий нарастает">
        <Slider value={st.crossfadeSeconds} min={0} max={12} step={0.5} onChange={(v) => set((x) => (x.crossfadeSeconds = v))} format={(v) => (v ? `${v} с` : "выкл")} />
      </Field>
      {st.crossfadeSeconds > 0 && <div className="muted" style={{ fontSize: 12 }}>При кроссфейде пауза между треками не используется.</div>}

      <Section>Эквалайзер</Section>
      <Field label="Включён">
        <Switch value={st.eqEnabled} onChange={(v) => set((x) => (x.eqEnabled = v))} />
      </Field>
      <div className="row" style={{ flexWrap: "wrap", margin: "6px 0 12px" }}>
        {Object.entries(EQ_PRESETS).map(([name, gains]) => (
          <button
            key={name}
            className={`btn small ${JSON.stringify(gains) === JSON.stringify(st.eq) ? "primary" : ""}`}
            onClick={() =>
              set((x) => {
                x.eq = [...gains];
                x.eqEnabled = true;
              })
            }
          >
            {name}
          </button>
        ))}
      </div>
      <div className={`${s.eq} ${st.eqEnabled ? "" : s.off}`}>
        {EQ_FREQS.map((f, i) => (
          <div key={f} className={s.band}>
            <span className={s.db}>{st.eq[i] > 0 ? "+" : ""}{st.eq[i]}</span>
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={st.eq[i]}
              className={s.vslider}
              onChange={(e) =>
                set((x) => {
                  x.eq = x.eq.map((g, j) => (j === i ? Number(e.target.value) : g));
                  x.eqEnabled = true;
                })
              }
            />
            <span className={s.freq}>{f >= 1000 ? `${f / 1000}k` : f}</span>
          </div>
        ))}
      </div>

      <Section>Библиотека</Section>
      <p className="muted" style={{ lineHeight: 1.6, marginTop: 0 }}>
        {nTracks(count)} ·{" "}
        {kind === "cloud"
          ? `общая библиотека сайта — её видят все. ${isAdmin ? "Вы вошли как владелец." : "Лайки, история и эквалайзер — только ваши."}`
          : kind === "disk"
            ? `папка «${root?.name}» на компьютере`
            : "хранится внутри браузера"}
      </p>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn" onClick={() => lib.rescan()}>
          <Icon name="undo" size={16} /> {kind === "cloud" ? "Обновить" : "Перечитать"}
        </button>
        {kind === "cloud" ? (
          <Link className="btn" href="/admin/">
            <Icon name="settings" size={16} /> {isAdmin ? "Запросы на удаление" : "Вход для владельца"}
          </Link>
        ) : (
          <button className="btn" onClick={exportZip} disabled={zipping}>
            <Icon name="download" size={16} /> {zipping ? "Собираю zip…" : "Скачать всё в zip"}
          </button>
        )}
        <button
          className="btn ghost"
          onClick={() => {
            if (confirm("Открыть другую библиотеку? Текущая останется на месте.")) lib.switchLibrary();
          }}
        >
          <Icon name="folder" size={16} /> Другая библиотека
        </button>
        <DuplicatesButton />
      </div>
      <p className="muted" style={{ fontSize: 12, lineHeight: 1.6, display: kind === "cloud" ? "none" : undefined }}>
        Чтобы перенести музыку на телефон: скачайте zip здесь, откройте приложение на телефоне и перетащите/выберите этот zip в «Треки → Добавить
        треки».
      </p>

      <Section>Авторасшифровка</Section>
      <Field label="Адрес помощника">
        <input className="input" value={st.transcriberUrl} onChange={(e) => set((x) => (x.transcriberUrl = e.target.value))} />
      </Field>
      <p className="muted" style={{ fontSize: 13 }}>Помощник: {helper}. Запуск — transcriber/start.bat, подробности в transcriber/README.md.</p>

      <Section>Приложение</Section>
      {installEvt ? (
        <button className="btn primary" onClick={() => installEvt.prompt()}>
          <Icon name="download" size={16} /> Установить как приложение
        </button>
      ) : (
        <p className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
          Установить: значок «Установить» в адресной строке Chrome/Edge, на телефоне — меню браузера → «Добавить на главный экран». Если кнопки нет —
          приложение уже установлено или сайт открыт не по https.
        </p>
      )}
      <p className="muted" style={{ fontSize: 12, lineHeight: 1.7 }}>
        Клавиши: пробел — пауза · ←/→ — 5 с · Shift+←/→ — трек · ↑/↓ — громкость · M — звук · L — нравится · F — полный экран · Esc — назад
      </p>
      <VersionLine />
    </div>
  );
}
