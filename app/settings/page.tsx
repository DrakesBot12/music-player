"use client";
import { statsHere } from "@/lib/stats/base";
import { useWave } from "@/store/wave";
import { useLibrary } from "@/store/library";
import { cloudConfigured } from "@/lib/storage/cloud";
import { APP_BUILD, appBuild, inApp } from "@/lib/native";
import { useTouch } from "@/components/hooks";
import { Switch } from "@/components/panels/controls";
import { AppGroup } from "@/components/settings/AppGroup";
import { DeckGroup } from "@/components/settings/DeckGroup";
import { DevicesGroup } from "@/components/devices/DevicesGroup";
import { Helper } from "@/components/settings/Helper";
import { LibraryGroup } from "@/components/settings/LibraryGroup";
import { Look } from "@/components/settings/Look";
import { Sound } from "@/components/settings/Sound";
import { Contents, Group, Row } from "@/components/settings/ui";
import { VersionLine } from "@/components/shell/messages/WhatsNew";
import { StatsSection } from "@/components/year/StatsSection";
import u from "@/components/settings/settings.module.css";

const SECTIONS: [string, string][] = [
  ["look", "Внешний вид"],
  ["deck", "Пластинка и кассета"],
  ["sound", "Звук"],
  ["wave", "Моя волна"],
  ["devices", "Мои устройства"],
  ["library", "Библиотека"],
  ["stats", "Статистика"],
  ["helper", "Авторасшифровка"],
  ["app", "Приложение"],
];

export default function SettingsPage() {
  const ask = useWave((w) => w.ask);
  // расшифровывает программа на компьютере, с телефона до неё не достать
  const helper = !useTouch();
  const devices = useLibrary((l) => l.kind !== "cloud") && cloudConfigured;
  // в приложении ставить нечего; раздел нужен, только когда вышла новая сборка
  const app = !inApp || appBuild() < APP_BUILD;
  const hidden = [!statsHere() && "stats", !helper && "helper", !app && "app", !devices && "devices"];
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
          {devices && <DevicesGroup />}
          <LibraryGroup />
          <StatsSection />
          {helper && <Helper />}
          {app && <AppGroup />}
          <VersionLine />
        </div>
        <Contents items={SECTIONS.filter(([id]) => !hidden.includes(id))} />
      </div>
    </div>
  );
}
