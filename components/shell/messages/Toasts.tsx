"use client";
import { useUI } from "@/store/ui";
import { Icon } from "../../ui/Icon";
import s from "../layout/shell.module.css";

export function Toasts() {
  const toasts = useUI((u) => u.toasts);
  const dismiss = useUI((u) => u.dismiss);
  return (
    <div className={s.toasts} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={s.toast}>
          {t.icon && <Icon name={t.icon} size={18} />}
          <span>{t.text}</span>
          {t.action && (
            <button
              className="btn small primary"
              onClick={() => {
                dismiss(t.id);
                t.action!.run();
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => dismiss(t.id)} aria-label="Закрыть уведомление">
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
