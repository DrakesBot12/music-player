"use client";
import { statsHere } from "@/lib/stats/base";
import { useWave } from "@/store/wave";
import { Switch } from "@/components/panels/controls";
import { AppGroup } from "@/components/settings/AppGroup";
import { DeckGroup } from "@/components/settings/DeckGroup";
import { Helper } from "@/components/settings/Helper";
import { LibraryGroup } from "@/components/settings/LibraryGroup";
import { Look } from "@/components/settings/Look";
import { Sound } from "@/components/settings/Sound";
import { Contents, Group, Row } from "@/components/settings/ui";
import { VersionLine } from "@/components/shell/WhatsNew";
import { StatsSection } from "@/components/year/StatsSection";
import u from "@/components/settings/settings.module.css";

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

export default function SettingsPage() {
  const ask = useWave((w) => w.ask);
  return (
    <div className="page fade-in">
      <h1>Настройки</h1>
      <div className={u.layout}>
        <div>
          <Look />
          <DeckGroup />
          <Sound />
          <Group id="wave" title="Моя волна">
            <Row
              label="Спрашивать о метках"
              hint="В конце трека появится карточка: верны ли его настроение, занятие и жанр. О каждом треке один раз."
            >
              <Switch value={ask} onChange={(v) => useWave.getState().setAsk(v)} />
            </Row>
          </Group>
          <LibraryGroup />
          <StatsSection />
          <Helper />
          <AppGroup />
          <VersionLine />
        </div>
        <Contents items={SECTIONS.filter(([id]) => id !== "stats" || statsHere())} />
      </div>
    </div>
  );
}
