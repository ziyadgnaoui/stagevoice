import { joinsPrevious, syllableText } from "../data/lyrics";
import { isSingable, type Song } from "../data/types";

/**
 * Export au format UltraStar (.txt), lisible par StageVoice, UltraStar Deluxe, Vocaluxe…
 * Grille : #BPM = 2 × tempo, soit une « beat » UltraStar = triple croche (précision ≈ 60 ms à 120 BPM).
 */
export function songToUltraStar(song: Song, audioName?: string): string {
  const tempo = song.bpm > 0 ? song.bpm : 120;
  const fileBpm = tempo * 2;
  const beatSec = 60 / (fileBpm * 4);
  const notes = song.notes.filter(isSingable).sort((a, b) => a.start - b.start);
  const first = notes.length ? notes[0].start : 0;
  const quarter = 60 / tempo;
  const offset = song.beatOffset ?? 0;
  // GAP sur un temps de la grille, au plus tard sur la première note.
  let gap = offset + Math.floor((first - offset) / quarter) * quarter;
  if (gap > first) gap -= quarter;
  if (gap < 0) gap = 0;
  const lines: string[] = [
    `#TITLE:${clean(song.title)}`,
    `#ARTIST:${clean(song.artist)}`,
    `#MP3:${clean(audioName ?? song.audioFile ?? "audio.mp3")}`,
    `#BPM:${fileBpm.toFixed(2)}`,
    `#GAP:${Math.round(gap * 1000)}`,
    "#CREATOR:StageVoice Studio",
  ];
  let lastEnd = 0;
  notes.forEach((n, i) => {
    let start = Math.max(0, Math.round((n.start - gap) / beatSec));
    if (i > 0 && start < lastEnd) start = lastEnd;
    const len = Math.max(1, Math.round((n.start + n.duration - gap) / beatSec) - start);
    if (i > 0 && n.newLine) lines.push(`- ${lastEnd}`);
    const kind = n.type === "golden" ? "*" : n.type === "freestyle" ? "F" : ":";
    const core = syllableText(n);
    const text = core === "" ? "~" : (i > 0 && !n.newLine && !joinsPrevious(n) ? " " : "") + core;
    lines.push(`${kind} ${start} ${len} ${n.midi - 60} ${text}`);
    lastEnd = start + len;
  });
  lines.push("E");
  return lines.join("\n") + "\n";
}

function clean(s: string): string {
  return s.replace(/[\r\n]/g, " ").trim();
}

/** Export JSON (format natif StageVoice, réimportable). */
export function songToJson(song: Song): string {
  const { builtin: _b, ...rest } = song;
  return JSON.stringify(rest, null, 2);
}
