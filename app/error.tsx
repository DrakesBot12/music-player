"use client";
import { useEffect } from "react";

/**
 * Ошибка внутри страницы: вместо белого экрана — сообщение и «Попробовать снова».
 * Боковая панель и плеер (они в layout) продолжают работать, музыка не прерывается.
 */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="page" role="alert">
      <h1 style={{ fontSize: 28, margin: "8px 0 10px" }}>Что-то пошло не так</h1>
      <p className="muted" style={{ lineHeight: 1.55, maxWidth: 560, margin: "0 0 18px" }}>
        Эта страница не смогла открыться. Музыка продолжает играть. Попробуйте ещё раз или перейдите на другую страницу.
      </p>
      <div className="row" style={{ gap: 10 }}>
        <button className="btn primary" onClick={() => retry()}>
          Попробовать снова
        </button>
        <button className="btn" onClick={() => window.location.reload()}>
          Перезагрузить
        </button>
      </div>
    </div>
  );
}
