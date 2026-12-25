import type { NoteType } from "../data/types";
import { parseLrc, type LrcLine } from "./lrc";
import type { DraftNote } from "./notes";
import { parseLyrics, type Syllable } from "./syllables";

export interface LyricNote extends DraftNote {
  lyric: string;
  newLine?: boolean;
  /** Absent = normale. */
  type?: NoteType;
}

export interface AlignStats {
  /** Syllabes qui n'ont trouvé aucune note (à placer à la main). */
  unplaced: number;
  /** Notes jugées parasites et retirées. */
  dropped: number;
  /** Notes coupées pour porter plusieurs syllabes. */
  splits: number;
  /** Notes tenues sur la syllabe précédente (mélismes). */
  melismas: number;
}

const ASSIGN = 1;
const MELISMA = 2;
const DROP = 3;
const SPLIT2 = 4;
const SPLIT3 = 5;
const SKIP = 6;

/**
 * Aligne des syllabes sur des notes détectées par programmation dynamique.
 * Opérations : syllabe -> note, mélisme (note tenue sur la syllabe précédente), note parasite
 * supprimée, note coupée en 2 ou 3 syllabes, syllabe sans note. Les débuts de lignes de paroles
 * sont attirés par les silences de la mélodie.
 */
export function alignLyrics(notes: DraftNote[], syl: Syllable[]): { notes: LyricNote[]; stats: AlignStats } {
  const N = notes.length;
  const S = syl.length;
  const W = S + 1;
  const D = new Float64Array((N + 1) * W).fill(Infinity);
  const op = new Uint8Array((N + 1) * W);
  D[0] = 0;
  const gap = (i: number) => (i === 0 ? 10 : notes[i].start - notes[i - 1].end);
  const dur = (i: number) => notes[i].end - notes[i].start;
  const lineCost = (i: number, j: number) => {
    const g = gap(i);
    if (syl[j].lineStart && j > 0) return 1.2 * (1 - Math.min(g, 0.6) / 0.6);
    // Un long silence au milieu d'une ligne de paroles est peu probable (souvent une note parasite avant).
    if (!syl[j].lineStart && i > 0 && g > 0.8) return 0.3 + 2.2 * Math.min(1, (g - 0.8) / 1.5);
    return 0;
  };
  const relax = (from: number, to: number, cost: number, code: number) => {
    const v = D[from] + cost;
    if (v < D[to]) {
      D[to] = v;
      op[to] = code;
    }
  };
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= S; j++) {
      const here = i * W + j;
      if (D[here] === Infinity) continue;
      // Un « e » muet facultatif peut rester sans note presque gratuitement (il est alors chanté avec la syllabe précédente).
      if (j < S) relax(here, here + 1, syl[j].optional ? 0.12 : 1.6, SKIP);
      if (i === N) continue;
      const nextRow = (i + 1) * W + j;
      relax(here, nextRow, 0.6 + 0.6 * notes[i].conf + 0.8 * Math.min(1, dur(i) / 0.5), DROP);
      if (j > 0 && i > 0) {
        const samePitch = notes[i].midi === notes[i - 1].midi ? 0.35 : 0;
        relax(here, nextRow, 0.55 + (gap(i) > 0.25 ? 2 : 0) + samePitch, MELISMA);
      }
      if (j < S) relax(here, nextRow + 1, lineCost(i, j), ASSIGN);
      if (j + 1 < S)
        relax(here, nextRow + 2, 0.9 + (dur(i) < 0.24 ? 1.2 : 0) + lineCost(i, j) + (syl[j + 1].lineStart ? 3 : 0), SPLIT2);
      if (j + 2 < S)
        relax(
          here,
          nextRow + 3,
          2.2 + (dur(i) < 0.36 ? 1.5 : 0) + lineCost(i, j) + (syl[j + 1].lineStart || syl[j + 2].lineStart ? 3 : 0),
          SPLIT3,
        );
    }
  }
  // Remontée du chemin optimal.
  const ops: { code: number; i: number; j: number }[] = [];
  let i = N;
  let j = S;
  while (i > 0 || j > 0) {
    const code = op[i * W + j];
    if (code === SKIP) {
      j -= 1;
      ops.push({ code, i, j });
      continue;
    }
    const k = code === ASSIGN ? 1 : code === SPLIT2 ? 2 : code === SPLIT3 ? 3 : 0;
    i -= 1;
    j -= k;
    ops.push({ code, i, j });
  }
  ops.reverse();
  const out: LyricNote[] = [];
  const stats: AlignStats = { unplaced: 0, dropped: 0, splits: 0, melismas: 0 };
  const text = (k: number) => (syl[k].wordStart ? syl[k].text : `~${syl[k].text}`);
  /** Note portant chaque syllabe (indice dans out), pour y recoller un « e » muet non chanté. */
  const noteOf = new Map<number, number>();
  for (const o of ops) {
    const n = notes[o.i];
    if (o.code === SKIP) {
      const prev = noteOf.get(o.j - 1);
      if (syl[o.j].optional && prev !== undefined) out[prev] = { ...out[prev], lyric: out[prev].lyric + syl[o.j].text };
      else if (!syl[o.j].optional) stats.unplaced++;
    } else if (o.code === DROP) stats.dropped++;
    else if (o.code === MELISMA) {
      stats.melismas++;
      out.push({ ...n, lyric: "~" });
    } else {
      const k = o.code === ASSIGN ? 1 : o.code === SPLIT2 ? 2 : 3;
      if (k > 1) stats.splits++;
      const step = (n.end - n.start) / k;
      for (let q = 0; q < k; q++) {
        const s = syl[o.j + q];
        noteOf.set(o.j + q, out.length);
        out.push({
          ...n,
          start: n.start + q * step,
          end: q === k - 1 ? n.end : n.start + (q + 1) * step,
          split: q > 0 ? true : n.split,
          lyric: text(o.j + q),
          ...(s.lineStart && o.j + q > 0 ? { newLine: true } : {}),
        });
      }
    }
  }
  return { notes: out, stats };
}

/** Avance (s) tolérée d'une voix sur l'horodatage de sa ligne, et durée maximale d'une ligne. */
const LINE_LEAD = 0.35;
const LINE_MAX = 12;

/**
 * Paroles synchronisées (LRC) : chaque ligne n'est alignée que sur les notes qui commencent entre
 * son horodatage et celui de la ligne suivante. Une note manquée ou parasite ne décale donc plus
 * les paroles des lignes suivantes. Les notes hors de toute ligne (intro, pont instrumental) sont retirées.
 */
export function alignLyricsTimed(notes: DraftNote[], lines: LrcLine[]): { notes: LyricNote[]; stats: AlignStats } {
  const out: LyricNote[] = [];
  const stats: AlignStats = { unplaced: 0, dropped: 0, splits: 0, melismas: 0 };
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  let k = 0;
  for (let li = 0; li < lines.length; li++) {
    const from = lines[li].time - LINE_LEAD;
    const next = li + 1 < lines.length ? lines[li + 1].time - LINE_LEAD : Infinity;
    const to = Math.min(next, lines[li].time + LINE_MAX);
    while (k < sorted.length && sorted[k].start < from) {
      stats.dropped++;
      k++;
    }
    const chunk: DraftNote[] = [];
    while (k < sorted.length && sorted[k].start < to) chunk.push(sorted[k++]);
    const syl = parseLyrics(lines[li].text, { sungMuteE: true });
    if (!syl.length) {
      stats.dropped += chunk.length;
      continue;
    }
    const r = alignLyrics(chunk, syl);
    stats.unplaced += r.stats.unplaced;
    stats.dropped += r.stats.dropped;
    stats.splits += r.stats.splits;
    stats.melismas += r.stats.melismas;
    r.notes.forEach((n, q) => out.push(q === 0 && out.length > 0 ? { ...n, newLine: true } : n));
  }
  stats.dropped += sorted.length - k;
  return { notes: out, stats };
}

/**
 * Pose des paroles sur des notes : texte libre (une ligne par phrase) ou paroles synchronisées LRC,
 * dont chaque ligne est alors calée sur son horodatage. Sans paroles : ♪ sur chaque note.
 */
export function placeLyrics(
  notes: DraftNote[],
  text: string,
): { notes: LyricNote[]; stats: AlignStats | null; syllables: number; timedLines: number } {
  const lrc = parseLrc(text);
  if (lrc) {
    const r = alignLyricsTimed(notes, lrc.lines);
    const syllables = lrc.lines.reduce((s, l) => s + parseLyrics(l.text).length, 0);
    return { ...r, syllables, timedLines: lrc.lines.filter((l) => l.text).length };
  }
  const syl = parseLyrics(text, { sungMuteE: true });
  if (!syl.length) return { notes: placeholderLyrics(notes), stats: null, syllables: 0, timedLines: 0 };
  const r = alignLyrics(notes, syl);
  return { ...r, syllables: syl.filter((s) => !s.optional).length, timedLines: 0 };
}

/** Sans paroles : une note de musique par note, lignes coupées aux respirations. */
export function placeholderLyrics(notes: DraftNote[]): LyricNote[] {
  let count = 0;
  return notes.map((n, i) => {
    const g = i === 0 ? 10 : n.start - notes[i - 1].end;
    const newLine = i > 0 && (g >= 0.5 || count >= 10);
    count = newLine ? 1 : count + 1;
    return { ...n, lyric: "♪", ...(newLine ? { newLine: true } : {}) };
  });
}
