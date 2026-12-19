import type { LyricLine, Song, SongNote } from "./types";

/** Une syllabe commençant par "~" se colle à la précédente (même mot). */
export function syllableText(n: SongNote): string {
  return n.lyric.startsWith("~") ? n.lyric.slice(1) : n.lyric;
}

export function joinsPrevious(n: SongNote): boolean {
  return n.lyric.startsWith("~");
}

/**
 * Découpe les notes en lignes de paroles : nouvelle ligne si `newLine`, sinon (partition
 * sans lignes) si un silence de plus de 1,2 s sépare deux notes, ou au-delà de 16 syllabes.
 */
export function buildLyricLines(song: Song): LyricLine[] {
  const lines: LyricLine[] = [];
  let cur: LyricLine | null = null;
  let lastEnd = -Infinity;
  // Si la partition marque ses lignes (UltraStar "-", "newLine"), on les respecte.
  const explicit = song.notes.some((n) => n.newLine);
  song.notes.forEach((n, i) => {
    if (n.type === "rest" || n.midi < 0) return;
    const gap = n.start - lastEnd;
    if (!cur || n.newLine || (!explicit && gap > 1.2) || cur.noteIdx.length >= 16) {
      cur = { start: n.start, end: n.start + n.duration, noteIdx: [] };
      lines.push(cur);
    }
    cur.noteIdx.push(i);
    cur.end = n.start + n.duration;
    lastEnd = cur.end;
  });
  return lines;
}
