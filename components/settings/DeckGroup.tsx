"use client";
import { useState } from "react";
import { RPM, usePrefs, type Deck, type VinylColor } from "@/store/prefs";
import { Seg, Slider, Switch } from "../panels/controls";
import { Group, HERE, Row, Sub } from "./ui";

const pref = usePrefs.getState;

export function DeckGroup() {
  const deck = usePrefs((p) => p.deck);
  const rpm = usePrefs((p) => p.rpm);
  const vinylColor = usePrefs((p) => p.vinylColor);
  const cassetteColor = usePrefs((p) => p.cassetteColor);
  const vinylDrops = usePrefs((p) => p.vinylDrops);
  const cassetteDrops = usePrefs((p) => p.cassetteDrops);
  const crackle = usePrefs((p) => p.crackle);
  const crackleLevel = usePrefs((p) => p.crackleLevel);
  const scratchSound = usePrefs((p) => p.scratchSound);
  // выбрали «Ничего» — настройки складываются с прежними подписями
  const [lastDeck, setLastDeck] = useState(deck);
  if (deck !== "none" && deck !== lastDeck) setLastDeck(deck);
  const tape = lastDeck === "cassette";

  return (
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
  );
}
