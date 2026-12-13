"use client";
import { useLibrary } from "@/store/library";
import { Slider, Switch } from "../panels/controls";
import { eqPreset, Equalizer } from "./Equalizer";
import { Block, Group, Row, Sub } from "./ui";

export function Sound() {
  const st = useLibrary((l) => l.data.settings);
  const set = (fn: (d: typeof st) => void) =>
    useLibrary.getState().updateData((d) => {
      fn(d.settings);
    });
  const eqName = eqPreset(st.eq);
  return (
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
          <Equalizer />
        </Block>
      </Sub>
    </Group>
  );
}
