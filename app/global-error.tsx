"use client";
import { useEffect } from "react";

/**
 * Ошибка в общей разметке (боковая панель, плеер): заменяет весь документ, поэтому свои
 * <html>/<body> и стили прямо здесь — глобальный CSS сюда не попадает.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const btn: React.CSSProperties = {
    font: "inherit",
    fontWeight: 600,
    padding: "10px 18px",
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,.14)",
    background: "rgba(255,255,255,.06)",
    color: "#f3f3f5",
    cursor: "pointer",
  };
  return (
    <html lang="ru">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#0b0b0d", color: "#f3f3f5", fontFamily: "system-ui, sans-serif" }}>
        <title>Лира — ошибка</title>
        <div role="alert" style={{ maxWidth: 460, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 26, margin: "0 0 10px" }}>Лира споткнулась</h1>
          <p style={{ color: "#a3a3ad", lineHeight: 1.55, margin: "0 0 20px" }}>
            Что-то пошло не так при открытии. Ваша музыка и настройки на месте — попробуйте ещё раз.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
            <button style={{ ...btn, background: "#f3f3f5", color: "#0b0b0d" }} onClick={() => retry()}>
              Попробовать снова
            </button>
            <button style={btn} onClick={() => window.location.reload()}>
              Перезагрузить
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
