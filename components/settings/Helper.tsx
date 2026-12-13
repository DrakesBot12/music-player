"use client";
import { useEffect, useState } from "react";
import { pingTranscriber } from "@/lib/lyrics/transcribe";
import { useLibrary } from "@/store/library";
import { Group, Row } from "./ui";

/** Помощник авторасшифровки на этом компьютере */
export function Helper() {
  const url = useLibrary((l) => l.data.settings.transcriberUrl);
  const [helper, setHelper] = useState<string>("проверяется…");
  useEffect(() => {
    // адрес набирают по букве — спрашиваем, когда ввод замер, и слушаем только последний ответ
    let alive = true;
    const timer = setTimeout(() => {
      pingTranscriber(url).then(
        (r) => alive && setHelper(r.ok ? `на связи (${r.model}, ${r.device === "cuda" ? "видеокарта" : "процессор"})` : "не запущен"),
      );
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [url]);

  return (
    <Group id="helper" title="Авторасшифровка текста" where={`Помощник ${helper}`}>
      <Row label="Адрес помощника" hint="Запуск: transcriber/start.bat, подробности в transcriber/README.md." wide>
        <input
          className="input"
          aria-label="Адрес помощника"
          value={url}
          onChange={(e) => useLibrary.getState().updateData((d) => {
              d.settings.transcriberUrl = e.target.value;
            })}
        />
      </Row>
    </Group>
  );
}
