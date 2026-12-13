"use client";
import { useRef, useState } from "react";
import { BRAND } from "@/lib/theme/brand";
import { usePrefs, type Glass, type LiquidKind, type ThemeMode } from "@/store/prefs";
import { Color, Seg, Switch } from "../panels/controls";
import { Group, HERE, Row, Sub } from "./ui";
import s from "./settings.module.css";

const pref = usePrefs.getState;

export function Look() {
  const glass = usePrefs((p) => p.glass);
  const liquidKind = usePrefs((p) => p.liquidKind);
  const collapsed = usePrefs((p) => p.sidebarCollapsed);
  const themeMode = usePrefs((p) => p.themeMode);
  const themeColor = usePrefs((p) => p.themeColor);
  // поле HEX — своё состояние, чтобы можно было стереть и набрать цвет заново
  const [hex, setHex] = useState(themeColor);
  const colorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hexFor, setHexFor] = useState(themeColor);
  if (hexFor !== themeColor) {
    setHexFor(themeColor);
    setHex(themeColor);
  }

  return (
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
  );
}
