import { noteName, pitchClassDiffCents, gradeFromCents } from "../audio/pitchMath";
import { live } from "../game/live";
import { useFrameValue } from "./common";

/**
 * Barre verticale de justesse (style accordeur) :
 *  - échelle de ±6 demi-tons autour de la note cible (modulo octave) ;
 *  - repère central fixe = note cible, avec son nom ;
 *  - curseur mobile = hauteur chantée, coloré selon l'écart
 *    (or = parfait, vert = juste, jaune = proche, rouge = faux) ;
 *  - indicateur discret de respiration pendant les silences.
 */
const RANGE = 6; // demi-tons de part et d'autre

export function PitchBar() {
  const v = useFrameValue(() => ({
    target: live.targetMidi,
    free: live.targetFree,
    sung: live.sungMidi,
    rest: live.inRest,
    phase: live.phase,
  }));
  const playing = v.phase === "playing" || v.phase === "countdown" || v.phase === "paused";
  const cents = v.target !== null && v.sung !== null && !v.free ? pitchClassDiffCents(v.sung, v.target) : null;
  const grade = cents !== null ? gradeFromCents(cents) : null;
  const color = grade === "perfect" ? "#ffd24a" : grade === "good" ? "#4ade80" : grade === "ok" ? "#facc15" : "#f87171";
  const toPct = (semi: number) => 50 - (semi / RANGE) * 50;

  return (
    <div className="pointer-events-none absolute right-8 top-1/2 flex h-[62vh] -translate-y-1/2 items-stretch gap-2">
      {/* Étiquettes de notes */}
      <div className="relative w-10 font-mono text-xs">
        {v.target !== null &&
          Array.from({ length: RANGE * 2 + 1 }, (_, k) => k - RANGE).map((s) => (
            <div
              key={s}
              className={`absolute right-0 -translate-y-1/2 ${s === 0 ? "text-base font-black text-white" : "text-white/40"}`}
              style={{ top: `${toPct(s)}%` }}
            >
              {noteName(v.target! + s)}
            </div>
          ))}
      </div>
      <div className="glass relative w-14 overflow-hidden rounded-full">
        {/* Zones de tolérance */}
        <div className="absolute inset-x-0 bg-amber-300/10" style={{ top: `${toPct(0.85)}%`, bottom: `${100 - toPct(-0.85)}%` }} />
        <div className="absolute inset-x-0 bg-emerald-400/15" style={{ top: `${toPct(0.5)}%`, bottom: `${100 - toPct(-0.5)}%` }} />
        <div className="absolute inset-x-0 bg-yellow-300/25" style={{ top: `${toPct(0.25)}%`, bottom: `${100 - toPct(-0.25)}%` }} />
        {/* Graduations */}
        {Array.from({ length: RANGE * 2 + 1 }, (_, k) => k - RANGE).map((s) => (
          <div key={s} className={`absolute left-1/2 h-px -translate-x-1/2 ${s === 0 ? "w-full bg-white/70" : "w-1/3 bg-white/25"}`} style={{ top: `${toPct(s)}%` }} />
        ))}
        {/* Repère fixe de la note cible */}
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-white shadow-[0_0_12px_white]" />
        {/* Curseur de la voix */}
        {cents !== null && playing && (
          <div
            className="absolute left-1/2 h-5 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[top] duration-75"
            style={{ top: `${toPct(cents / 100)}%`, background: color, boxShadow: `0 0 18px ${color}, 0 0 4px white` }}
          />
        )}
        {/* Respiration */}
        {v.rest && playing && (
          <div className="absolute inset-x-0 bottom-3 text-center text-[10px] font-semibold uppercase tracking-widest text-cyan-200/70">souffle</div>
        )}
      </div>
      <div className="flex w-16 flex-col items-start justify-center">
        {v.free ? (
          <>
            <div className={`text-2xl font-black ${v.rest ? "text-cyan-100/40" : "text-cyan-200"}`}>FLOW</div>
            <div className="text-[10px] uppercase tracking-widest text-white/50">{v.rest ? "suivante" : "rythme"}</div>
          </>
        ) : (
          <>
            <div className={`text-3xl font-black ${v.rest ? "text-white/40" : "text-white"}`}>{v.target !== null ? noteName(v.target) : "–"}</div>
            <div className="text-[10px] uppercase tracking-widest text-white/50">{v.rest ? "suivante" : "cible"}</div>
          </>
        )}
        {cents !== null && !v.rest && (
          <div className="mt-1 font-mono text-xs" style={{ color }}>
            {cents > 0 ? "+" : ""}
            {Math.round(cents)} ¢
          </div>
        )}
      </div>
    </div>
  );
}
