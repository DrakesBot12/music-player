"use client";
import { useLibrary } from "@/store/library";
import { Modal } from "../ui/Modal";

/** «В папке найдено N треков не по формату — разложить?» */
export function LoosePrompt() {
  const loose = useLibrary((l) => l.loose);
  const importing = useLibrary((l) => l.importing);
  if (!loose || importing) return null;
  const { audioCount, lyricsCount } = loose;
  const dismiss = () => useLibrary.getState().dismissLoose();
  return (
    <Modal title={`Найдено треков: ${audioCount}`} onClose={dismiss}>
      <p style={{ lineHeight: 1.55, margin: 0 }}>
        В папке библиотеки лежат музыкальные файлы, которые ещё не разложены по формату «папка = трек»
        {lyricsCount ? `, и тексты к ним: ${lyricsCount}` : ""}. Использовать их?
      </p>
      <ul className="muted" style={{ fontSize: 13, lineHeight: 1.6, margin: "12px 0", paddingLeft: 18 }}>
        <li>каждый трек переедет в свою папку с названием, обложку достану из тегов;</li>
        <li>номера в начале имени («001. ») уберу, порядок сохранится;</li>
        <li>тексты .lrc станут lyrics.lrc, а .txt без таймингов — заготовкой для «Синхронизации» (кодировку поправлю);</li>
        <li>исходные файлы удалятся только после того, как все копии записаны. Остановить можно кнопкой «Стоп».</li>
      </ul>
      <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
        <button className="btn" onClick={dismiss}>
          Нет
        </button>
        <button className="btn primary" onClick={() => useLibrary.getState().organizeLoose()}>
          Да, разложить
        </button>
      </div>
    </Modal>
  );
}
