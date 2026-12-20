"use client";
import { useState } from "react";
import { signIn } from "@/lib/storage/cloud";

/** Вход владельца: без него облако закрыто */
export function OwnerLogin({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signIn(email.trim(), password);
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 10, width: "100%", maxWidth: 360 }}>
      <input className="input" type="email" autoComplete="username" placeholder="Почта" aria-label="Почта" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input
        className="input"
        type="password"
        autoComplete="current-password"
        placeholder="Пароль"
        aria-label="Пароль"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />
      {error && (
        <div role="alert" style={{ color: "var(--danger, #ff6b6b)", fontSize: 13 }}>
          {error}
        </div>
      )}
      <button className="btn primary" disabled={busy}>
        {busy ? "Вхожу…" : "Войти"}
      </button>
    </form>
  );
}
