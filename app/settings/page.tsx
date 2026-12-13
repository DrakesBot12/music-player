"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLibrary } from "@/store/library";
import { EQ_FREQS, EQ_PRESETS } from "@/lib/defaults";
import { pingTranscriber } from "@/lib/transcribe";
import { listEntries } from "@/lib/storage/fs";
import { toast, useUI } from "@/store/ui";
import { Color, Seg, Slider, Switch } from "@/components/panels/controls";
import { Block, Contents, Group, Row, Sub } from "@/components/settings/ui";
import u from "@/components/settings/settings.module.css";
import { RPM, usePrefs, type Deck, type VinylColor, type Glass, type LiquidKind, type ThemeMode } from "@/store/prefs";
import { BRAND } from "@/lib/brand";
import { Icon } from "@/components/ui/Icon";
import { DuplicatesButton } from "@/components/track/DuplicatesButton";
import { VersionLine } from "@/components/shell/WhatsNew";
import s from "./settings.module.css";
import { nTracks } from "@/lib/plural";
import { useWave } from "@/store/wave";
import { statsHere } from "@/lib/stats";
import { StatsSection } from "@/components/year/StatsSection";

const pref = usePrefs.getState;
const HERE = "Только на этом устройстве";

export default function SettingsPage() {
  const st = useLibrary((l) => l.data.settings);
  const kind = useLibrary((l) => l.kind);
  const root = useLibrary((l) => l.root);
  const count = useLibrary((l) => l.tracks.length);
  const isAdmin = useLibrary((l) => l.isAdmin);
  const lib = useLibrary.getState();
  const [helper, setHelper] = useState<string>("проверяется…");
  const [zipping, setZipping] = useState(false);
  const installEvt = useUI((u) => u.installPrompt);
  const glass = usePrefs((p) => p.glass);
  const liquidKind = usePrefs((p) => p.liquidKind);
  const collapsed = usePrefs((p) => p.sidebarCollapsed);
  const ask = useWave((w) => w.ask);
  const themeMode = usePrefs((p) => p.themeMode);
  const deck = usePrefs((p) => p.deck);
  const rpm = usePrefs((p) => p.rpm);
  const vinylColor = usePrefs((p) => p.vinylColor);
  const cassetteColor = usePrefs((p) => p.cassetteColor);
  const vinylDrops = usePrefs((p) => p.vinylDrops);
  const cassetteDrops = usePrefs((p) => p.cassetteDrops);
  const crackle = usePrefs((p) => p.crackle);
  const crackleLevel = usePrefs((p) => p.crackleLevel);
  const scratchSound = usePrefs((p) => p.scratchSound);
  const themeColor = usePrefs((p) => p.themeColor);
  // поле HEX — своё состояние, чтобы можно было стереть и набрать цвет заново
  const [hex, setHex] = useState(themeColor);
  const colorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
    // адрес набирают по букве — спрашиваем, когда ввод замер, и слушаем только последний ответ
    let alive = true;
    const timer = setTimeout(() => {
      pingTranscriber(st.transcriberUrl).then(
        (r) => alive && setHelper(r.ok ? `на связи (${r.model}, ${r.device === "cuda" ? "видеокарта" : "процессор"})` : "не запущен"),
      );
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [st.transcriberUrl]);

  /**
   * Вся библиотека в zip — чтобы перенести на телефон. Архив собирается потоком
   * (аудит D-04): где можно — сразу в файл на диске, иначе кусками в Blob,
   * без второй полной копии в памяти и без замирания интерфейса.
   */
  const exportZip = async () => {
    if (!root) return;
    const NAME = "Лира-библиотека.zip";
    type Picker = (o: object) => Promise<FileSystemFileHandle>;
    const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;
    let out: FileSystemWritableFileStream | null = null;
    if (picker) {
      try {
        const h = await picker({ suggestedName: NAME, types: [{ description: "Архив zip", accept: { "application/zip": [".zip"] } }] });
        out = await h.createWritable();
      } catch (e) {
        if ((e as DOMException).name === "AbortError") return; // передумали
      }
    }
    setZipping(true);
    const parts: BlobPart[] = [];
    let writes: Promise<void> = Promise.resolve();
    try {
      const { Zip, ZipPassThrough } = await import("fflate");
      let finish!: () => void;
      let failZip!: (e: unknown) => void;
      const done = new Promise<void>((res, rej) => {
        finish = res;
        failZip = rej;
      });
      const zip = new Zip((err, chunk, final) => {
        if (err) return failZip(err);
        if (out) {
          const w = out;
          writes = writes.then(() => w.write(chunk as Uint8Array<ArrayBuffer>));
        } else parts.push(chunk as Uint8Array<ArrayBuffer>);
        if (final) writes.then(finish, failZip);
      });
      const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
        for (const e of await listEntries(dir)) {
          if (e.kind === "file") {
            const f = await (e as FileSystemFileHandle).getFile();
            const entry = new ZipPassThrough(prefix + e.name);
            zip.add(entry);
            const reader = f.stream().getReader();
            for (;;) {
              const { value, done: end } = await reader.read();
              if (end) break;
              entry.push(value, false);
              await writes; // не читаем быстрее, чем пишется на диск
            }
            entry.push(new Uint8Array(0), true);
            await writes;
          } else await walk(e as FileSystemDirectoryHandle, `${prefix}${e.name}/`);
        }
      };
      await walk(root, "");
      zip.end();
      await done;
      if (out) {
        await out.close();
        toast("Архив сохранён");
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(parts, { type: "application/zip" }));
        a.download = NAME;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } catch (e) {
      await out?.abort().catch(() => {});
      toast(`Не получилось: ${(e as Error).message}`);
    } finally {
      setZipping(false);
    }
  };

  const eqName = Object.entries(EQ_PRESETS).find(([, g]) => JSON.stringify(g) === JSON.stringify(st.eq))?.[0];
  // выбрали «Ничего» — настройки складываются с прежними подписями
  const [lastDeck, setLastDeck] = useState(deck);
  if (deck !== "none" && deck !== lastDeck) setLastDeck(deck);
  const tape = lastDeck === "cassette";

  return (
    <div className="page fade-in">
      <h1>Настройки</h1>
      <div className={u.layout}>
        <div>
          <Group id="look" title="Внешний вид" where={HERE}>
            <Row label="Цвет сайта" hint="«Из обложки»: сайт красится под играющий трек.">
              <Seg<ThemeMode>
                value={themeMode}
                options={[
                  ["brand", "Фирменный"],
                  ["cover", "Из обложки"],
                  ["custom", "Свой"],
                ]}
                onChange={(v) => pref().setThemeMode(v)}
              />
            </Row>
            <Sub open={themeMode === "custom"}>
              <Row label="Свой цвет">
                <Color
                  value={hex}
                  onChange={(v) => {
                    setHex(v);
                    // пока ведут по палитре — перекрашиваем сайт не на каждый шаг (аудит D-02)
                    if (colorTimer.current) clearTimeout(colorTimer.current);
                    colorTimer.current = setTimeout(() => pref().setThemeColor(v), 120);
                  }}
                />
                {themeColor !== BRAND.pink && (
                  <button className="btn small ghost" onClick={() => pref().setThemeColor(BRAND.pink)}>
                    Сбросить
                  </button>
                )}
              </Row>
            </Sub>
            <Row label="Стекло" hint="Из чего сделаны плеер, меню и окна. «Без стекла» легче для слабых устройств.">
              <Seg<Glass>
                value={glass}
                options={[
                  ["frosted", "Матовое"],
                  ["liquid", "Жидкое"],
                  ["off", "Без стекла"],
                ]}
                onChange={(v) => pref().setGlass(v)}
              />
            </Row>
            <Sub open={glass === "liquid"}>
              <Row label="Вид жидкого стекла">
                <Seg<LiquidKind>
                  value={liquidKind}
                  options={[
                    ["frosted", "Матовое"],
                    ["clear", "Прозрачное"],
                    ["dark", "Тёмное"],
                  ]}
                  onChange={(v) => pref().setLiquidKind(v)}
                />
              </Row>
            </Sub>
            <div className={s.pcOnly}>
              <Row label="Узкая боковая панель" hint="Только значки, подписи видны при наведении.">
                <Switch value={collapsed} onChange={(v) => pref().setSidebarCollapsed(v)} />
              </Row>
            </div>
          </Group>

          <Group id="deck" title="Пластинка и кассета" where={HERE}>
            <Row
              label="Что крутится на главной"
              hint={
                deck === "none"
                  ? "Только название и кнопки."
                  : tape
                    ? "Катушки можно крутить рукой, это перемотка."
                    : "Пластинку можно крутить рукой, это перемотка."
              }
            >
              <Seg<Deck>
                value={deck}
                options={[
                  ["vinyl", "Пластинка"],
                  ["cassette", "Кассета"],
                  ["none", "Ничего"],
                ]}
                onChange={(v) => pref().setVinyl({ deck: v })}
              />
            </Row>
            <Sub open={deck !== "none"}>
              <Row label={tape ? "Цвет кассеты" : "Цвет пластинки"}>
                <Seg<VinylColor>
                  value={tape ? cassetteColor : vinylColor}
                  options={[
                    ["black", "Чёрная"],
                    ["cover", "Из обложки"],
                    ["clear", "Прозрачная"],
                  ]}
                  onChange={(v) => pref().setVinyl(tape ? { cassetteColor: v } : { vinylColor: v })}
                />
              </Row>
              <Row label="Брызги краски" hint="Поверх любого цвета, в цветах обложки. У каждого трека свои.">
                <Switch value={tape ? cassetteDrops : vinylDrops} onChange={(v) => pref().setVinyl(tape ? { cassetteDrops: v } : { vinylDrops: v })} />
              </Row>
              <Row label="Скорость вращения" hint="На музыку не влияет." wide>
                <Slider value={rpm} min={RPM.min} max={RPM.max} onChange={(v) => pref().setVinyl({ rpm: v })} format={(v) => `${v} об/мин`} />
              </Row>
              <Row label="Звук под рукой" hint="Пока крутите, слышно, как музыка тянется за рукой.">
                <Switch value={scratchSound} onChange={(v) => pref().setVinyl({ scratchSound: v })} />
              </Row>
              <Row
                label={tape ? "Шипение плёнки" : "Треск пластинки"}
                hint={tape ? "Тихий шум поверх музыки и щелчок кнопки в начале трека." : "Тихий шорох поверх музыки и стук иглы в начале трека."}
              >
                <Switch value={crackle} onChange={(v) => pref().setVinyl({ crackle: v })} />
              </Row>
              <Sub open={crackle}>
                <Row label={tape ? "Громкость шипения" : "Громкость треска"} wide>
                  <Slider
                    value={crackleLevel}
                    min={0.05}
                    max={1}
                    step={0.05}
                    onChange={(v) => pref().setVinyl({ crackleLevel: v })}
                    format={(v) => `${Math.round(v * 100)} %`}
                  />
                </Row>
              </Sub>
            </Sub>
          </Group>

          <Group id="sound" title="Звук" where="Для всей библиотеки">
            <Row label="Кроссфейд" hint="Конец трека затихает, а следующий уже нарастает." wide>
              <Slider
                value={st.crossfadeSeconds}
                min={0}
                max={12}
                step={0.5}
                onChange={(v) => set((x) => (x.crossfadeSeconds = v))}
                format={(v) => (v ? `${v} с` : "выкл")}
              />
            </Row>
            <Row label="Пауза между треками" hint={st.crossfadeSeconds > 0 ? "Сейчас не действует: включён кроссфейд." : undefined} wide>
              <Slider
                value={st.gapSeconds}
                min={0}
                max={3}
                step={0.1}
                onChange={(v) => set((x) => (x.gapSeconds = v))}
                format={(v) => `${v.toFixed(1)} с`}
              />
            </Row>
            <Row label="Эквалайзер" hint={st.eqEnabled ? `Сейчас: ${eqName ?? "свой"}.` : "Больше баса, вокала или верхов."}>
              <Switch value={st.eqEnabled} onChange={(v) => set((x) => (x.eqEnabled = v))} />
            </Row>
            <Sub open={st.eqEnabled}>
              <Block>
                <div className={u.buttons} style={{ marginBottom: 14 }}>
                  {Object.entries(EQ_PRESETS).map(([name, gains]) => (
                    <button
                      key={name}
                      className={`btn small ${name === eqName ? "primary" : ""}`}
                      aria-pressed={name === eqName}
                      onClick={() => set((x) => (x.eq = [...gains]))}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <div className={s.eq}>
                  {EQ_FREQS.map((f, i) => (
                    <div key={f} className={s.band}>
                      <span className={s.db}>
                        {st.eq[i] > 0 ? "+" : ""}
                        {st.eq[i]}
                      </span>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={1}
                        value={st.eq[i]}
                        className={s.vslider}
                        aria-label={f >= 1000 ? `${f / 1000} кГц` : `${f} Гц`}
                        aria-valuetext={`${st.eq[i]} дБ`}
                        onChange={(e) => set((x) => (x.eq = x.eq.map((g, j) => (j === i ? Number(e.target.value) : g))))}
                      />
                      <span className={s.freq}>{f >= 1000 ? `${f / 1000}k` : f}</span>
                    </div>
                  ))}
                </div>
              </Block>
            </Sub>
          </Group>

          <Group id="wave" title="Моя волна">
            <Row
              label="Спрашивать о метках"
              hint="В конце трека появится карточка: верны ли его настроение, занятие и жанр. О каждом треке один раз."
            >
              <Switch value={ask} onChange={(v) => useWave.getState().setAsk(v)} />
            </Row>
          </Group>

          <Group id="library" title="Библиотека" where={nTracks(count)}>
            <Block>
              <p>
                {kind === "cloud"
                  ? `Общая библиотека сайта, её видят все. ${isAdmin ? "Вы вошли как владелец." : "Лайки, история и эквалайзер только ваши."}`
                  : kind === "disk"
                    ? `Папка «${root?.name}» на компьютере.`
                    : "Хранится внутри браузера."}
              </p>
              <div className={u.buttons}>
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
                  className="btn"
                  onClick={() => {
                    if (confirm("Открыть другую библиотеку? Текущая останется на месте.")) lib.switchLibrary();
                  }}
                >
                  <Icon name="folder" size={16} /> Другая библиотека
                </button>
                <DuplicatesButton />
              </div>
              {kind !== "cloud" && (
                <p>Чтобы перенести музыку на телефон, скачайте zip и выберите его на телефоне: «Треки», затем «Добавить треки».</p>
              )}
            </Block>
          </Group>

          <StatsSection />

          <Group id="helper" title="Авторасшифровка текста" where={`Помощник ${helper}`}>
            <Row label="Адрес помощника" hint="Запуск: transcriber/start.bat, подробности в transcriber/README.md." wide>
              <input
                className="input"
                aria-label="Адрес помощника"
                value={st.transcriberUrl}
                onChange={(e) => set((x) => (x.transcriberUrl = e.target.value))}
              />
            </Row>
          </Group>

          <Group id="app" title="Приложение">
            <Block>
              {installEvt ? (
                <button className="btn primary" onClick={() => installEvt.prompt()}>
                  <Icon name="download" size={16} /> Установить как приложение
                </button>
              ) : (
                <p>
                  Установить: значок в адресной строке Chrome или Edge, на телефоне меню браузера, «Добавить на главный экран». Если значка нет, Лира
                  уже установлена.
                </p>
              )}
            </Block>
            <div className={`${u.block} ${s.pcOnly}`}>
              <dl className={u.keys}>
                {KEYS.map(([what, key]) => (
                  <div key={what}>
                    <dt>{what}</dt>
                    <dd>
                      <kbd>{key}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </Group>
          <VersionLine />
        </div>
        <Contents items={SECTIONS.filter(([id]) => id !== "stats" || statsHere())} />
      </div>
    </div>
  );
}

const SECTIONS: [string, string][] = [
  ["look", "Внешний вид"],
  ["deck", "Пластинка и кассета"],
  ["sound", "Звук"],
  ["wave", "Моя волна"],
  ["library", "Библиотека"],
  ["stats", "Статистика"],
  ["helper", "Авторасшифровка"],
  ["app", "Приложение"],
];

const KEYS = [
  ["Быстрая команда", "Ctrl K"],
  ["Играть, пауза", "Пробел"],
  ["На 5 секунд", "← →"],
  ["Другой трек", "Shift ← →"],
  ["Громкость", "↑ ↓"],
  ["Без звука", "M"],
  ["Нравится", "L"],
  ["Полный экран", "F"],
  ["Назад", "Esc"],
];
