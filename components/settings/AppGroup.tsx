"use client";
import { APP_BUILD, APP_URL, appBuild, inApp } from "@/lib/native";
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
      {inApp ? (
        <Block>
          {appBuild() < APP_BUILD ? (
            <a className="btn primary" href={APP_URL}>
              <Icon name="download" size={16} /> Скачать новое приложение
            </a>
          ) : (
            <p>Вы в приложении для Android. Лира в нём обновляется сама.</p>
          )}
        </Block>
      ) : (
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
          {APP_BUILD > 0 && (
            <>
              <p>Приложение для Android 10 и новее открывает папку с музыкой без вопросов и играет с погашенным экраном.</p>
              <a className="btn" href={APP_URL}>
                <Icon name="download" size={16} /> Скачать для Android
              </a>
            </>
          )}
        </Block>
      )}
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
