/** Знак «Лиры»: античная лира — два изогнутых рога, перекладина, резонатор и три струны. */
export function LyreMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <g strokeWidth={1.9}>
        <path d="M8 18.5C5.2 16.6 4.4 13 5.6 10.2C6.5 8.1 7.9 7.4 7.6 5.4C7.4 4.3 6.6 3.6 5.6 3.4" />
        <path d="M16 18.5C18.8 16.6 19.6 13 18.4 10.2C17.5 8.1 16.1 7.4 16.4 5.4C16.6 4.3 17.4 3.6 18.4 3.4" />
        <path d="M7.2 7.2H16.8" />
        <path d="M7 18.5H17C17 19.9 15.9 21 14.5 21H9.5C8.1 21 7 19.9 7 18.5Z" />
      </g>
      <path d="M10 7.6V18.2M12 7.6V18.2M14 7.6V18.2" strokeWidth={1.3} />
    </svg>
  );
}
