import { Icon } from "./Icon";
import s from "./ui.module.css";

/** Пустое место: значок, короткий текст и кнопка, что делать дальше. */
export function EmptyState({
  icon,
  title,
  text,
  children,
}: {
  icon: string;
  title: string;
  text?: React.ReactNode;
  /** кнопки действия */
  children?: React.ReactNode;
}) {
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon}>
        <Icon name={icon} size={22} />
      </span>
      <div className={s.emptyTitle}>{title}</div>
      {text && <p className={s.emptyText}>{text}</p>}
      {children && <div className={s.emptyActions}>{children}</div>}
    </div>
  );
}
