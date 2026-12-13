import { loudness } from "@/lib/audio/engine";
import { needleDrop, setCrackle, setVinylVolume, tapeClick } from "@/lib/audio/scratch";
import { usePlayer } from "@/store/player";
import { usePrefs } from "@/store/prefs";

/** Треск (а у кассеты — шипение плёнки) идёт вместе с музыкой, где бы в Лире вы ни были. */
export function wireVinylSound() {
  const sync = () => {
    const { playing, buffering, volume, muted } = usePlayer.getState();
    const { crackle, crackleLevel, deck } = usePrefs.getState();
    setVinylVolume(loudness(volume, muted));
    setCrackle(crackle && deck !== "none" && playing && !buffering, crackleLevel, deck === "cassette");
  };
  const offPlayer = usePlayer.subscribe((p, was) => {
    if (p.playing !== was.playing || p.buffering !== was.buffering || p.volume !== was.volume || p.muted !== was.muted) sync();
    const { crackle, crackleLevel, deck } = usePrefs.getState();
    const track = p.queue[p.index];
    // игла опускается (или щёлкает кнопка), когда запустили и когда сменился трек
    if (crackle && deck !== "none" && p.playing && (!was.playing || (track !== was.queue[was.index] && !!was.queue[was.index]))) {
      if (deck === "cassette") tapeClick(crackleLevel);
      else needleDrop(crackleLevel);
    }
  });
  const offPrefs = usePrefs.subscribe((p, was) => {
    if (p.crackle !== was.crackle || p.deck !== was.deck || p.crackleLevel !== was.crackleLevel) sync();
  });
  sync();
  return () => {
    offPlayer();
    offPrefs();
    setCrackle(false, 0, false);
  };
}
