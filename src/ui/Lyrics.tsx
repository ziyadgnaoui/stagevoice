import { useMemo } from "react";
import type { Grade } from "../audio/pitchMath";
import { buildLyricLines, joinsPrevious, syllableText } from "../data/lyrics";
import type { Song } from "../data/types";
import { DUEL_COLORS } from "../game/duel";
import { live } from "../game/live";
import { useFrameValue } from "./common";

const GRADE_COLOR: Record<Grade, string> = { perfect: "#ffd24a", good: "#4ade80", ok: "#facc15", miss: "#f87171" };

/**
 * Paroles karaoké : ligne en cours avec surlignage progressif syllabe par syllabe
 * (la couleur des syllabes passées reflète le verdict), et ligne suivante en aperçu.
 */
export function Lyrics({ song, verdicts, duelNames }: { song: Song; verdicts: Map<number, Grade>; duelNames?: [string, string] | null }) {
  const lines = useMemo(() => buildLyricLines(song), [song]);
  const t = useFrameValue(() => live.songTime);

  // Ligne courante : la première qui n'est pas terminée (avec 0,3 s de marge).
  let idx = lines.findIndex((l) => l.end + 0.3 > t);
  if (idx < 0) idx = lines.length;
  const current = lines[idx];
  const next = lines[idx + 1];
  const startsIn = current ? current.start - t : 0;

  const render = (line: (typeof lines)[number], active: boolean) =>
    line.noteIdx.map((ni, k) => {
      const n = song.notes[ni];
      const text = syllableText(n);
      const space = k > 0 && !joinsPrevious(n) ? " " : "";
      const p = active ? Math.max(0, Math.min(1, (t - n.start) / n.duration)) : 0;
      const verdict = verdicts.get(ni);
      const done = active ? (verdict ? GRADE_COLOR[verdict] : "#ff7ae6") : "#ffffff";
      const golden = n.type === "golden";
      return (
        <span key={ni}>
          {space}
          <span
            className={`syllable ${golden ? "font-black" : ""}`}
            style={{
              backgroundImage: `linear-gradient(90deg, ${done} ${p * 100}%, ${golden ? "#ffe9a8" : active ? "#ffffff" : "rgba(255,255,255,0.55)"} ${p * 100}%)`,
              filter: golden ? "drop-shadow(0 0 6px rgba(255,210,74,0.7))" : undefined,
            }}
          >
            {text}
          </span>
        </span>
      );
    });

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-8 flex flex-col items-center gap-1 px-32">
      {current && (
        <div className="glass relative rounded-2xl px-8 py-3 text-center" style={duelNames ? { boxShadow: `0 0 0 2px ${DUEL_COLORS[idx % 2]}` } : undefined}>
          {duelNames && (
            <div
              className="absolute -top-3.5 left-5 rounded-full px-3 py-0.5 text-sm font-black text-black shadow-lg"
              style={{ background: DUEL_COLORS[idx % 2] }}
              data-testid="duel-singer"
            >
              🎤 {duelNames[idx % 2]}
            </div>
          )}
          {startsIn > 0.2 && startsIn < 3 && (
            <div className="absolute -top-3 left-1/2 flex -translate-x-1/2 gap-1">
              {[2, 1, 0].map((k) => (
                <span key={k} className={`h-2 w-2 rounded-full ${startsIn > k ? "bg-cyan-300" : "bg-white/20"}`} />
              ))}
            </div>
          )}
          <div className="text-4xl font-extrabold tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">{render(current, true)}</div>
        </div>
      )}
      {next && (
        <div className="text-xl font-semibold text-white/55 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
          {duelNames && <span className="mr-2 text-base font-black" style={{ color: DUEL_COLORS[(idx + 1) % 2] }}>{duelNames[(idx + 1) % 2]} :</span>}
          {render(next, false)}
        </div>
      )}
    </div>
  );
}
