"use client";
import { useUI } from "@/store/ui";
import { Icon } from "../ui/Icon";
import { Block, Group } from "./ui";
import u from "./settings.module.css";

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

export function AppGroup() {
  const installEvt = useUI((u) => u.installPrompt);
  return (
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
      <div className={`${u.block} ${u.pcOnly}`}>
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
  );
}
