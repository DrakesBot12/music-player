/** Контур — SVG-фильтром по силуэту букв, а не -webkit-text-stroke:
 *  у переменных шрифтов stroke обводит каждую часть буквы и даёт линии внутри. */
export function OutlineFilter({ id, width, color, hollow }: { id: string; width: number; color: string; hollow: boolean }) {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <filter id={id} x="-10%" y="-30%" width="120%" height="160%" colorInterpolationFilters="sRGB">
        {hollow ? (
          <>
            {/* кольцо шириной width по краю силуэта: расширенный минус суженный */}
            <feMorphology in="SourceAlpha" operator="dilate" radius={width / 2} result="outer" />
            <feMorphology in="SourceAlpha" operator="erode" radius={width / 2} result="inner" />
            <feComposite in="outer" in2="inner" operator="out" result="ring" />
            <feFlood floodColor={color} />
            <feComposite in2="ring" operator="in" />
          </>
        ) : (
          <>
            {/* обводка снаружи, заливка поверх — тоже без внутренних линий */}
            <feMorphology in="SourceAlpha" operator="dilate" radius={width} result="outer" />
            <feFlood floodColor={color} />
            <feComposite in2="outer" operator="in" result="stroke" />
            <feMerge>
              <feMergeNode in="stroke" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </>
        )}
      </filter>
    </svg>
  );
}
