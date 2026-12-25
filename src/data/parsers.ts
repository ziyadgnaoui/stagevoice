import type { Difficulty, NoteType, Song, SongNote } from "./types";

export class SongParseError extends Error {}

const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];
const NOTE_TYPES: NoteType[] = ["normal", "golden", "rest", "freestyle"];

function slug(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

/** Valide et normalise une chanson au format JSON StageVoice. */
export function parseSongJson(input: string | unknown): Song {
  let raw: unknown;
  try {
    raw = typeof input === "string" ? JSON.parse(input) : input;
  } catch (e) {
    throw new SongParseError(`JSON invalide : ${(e as Error).message}`);
  }
  if (!raw || typeof raw !== "object") throw new SongParseError("Le fichier doit contenir un objet chanson.");
  const o = raw as Record<string, unknown>;
  const title = typeof o.title === "string" && o.title.trim() ? o.title.trim() : null;
  if (!title) throw new SongParseError("Champ « title » manquant.");
  if (!Array.isArray(o.notes) || o.notes.length === 0) throw new SongParseError("Champ « notes » manquant ou vide.");

  const notes: SongNote[] = o.notes.map((n, i) => {
    const r = n as Record<string, unknown>;
    const start = Number(r.start);
    const duration = Number(r.duration);
    const midi = Number(r.midi ?? -1);
    if (!Number.isFinite(start) || start < 0) throw new SongParseError(`Note ${i + 1} : « start » invalide.`);
    if (!Number.isFinite(duration) || duration <= 0) throw new SongParseError(`Note ${i + 1} : « duration » invalide.`);
    if (!Number.isFinite(midi) || midi > 127) throw new SongParseError(`Note ${i + 1} : « midi » invalide.`);
    let type = (typeof r.type === "string" ? r.type : "normal") as NoteType;
    if (!NOTE_TYPES.includes(type)) type = "normal";
    if (midi < 0) type = "rest";
    return {
      start,
      duration,
      midi: midi < 0 ? -1 : Math.round(midi),
      lyric: typeof r.lyric === "string" ? r.lyric : "",
      type,
      ...(r.newLine === true ? { newLine: true } : {}),
    };
  });
  notes.sort((a, b) => a.start - b.start);

  const difficulty = DIFFICULTIES.includes(o.difficulty as Difficulty) ? (o.difficulty as Difficulty) : "medium";
  const bpm = Number(o.bpm);
  const gap = Number(o.gap ?? 0);
  return {
    id: typeof o.id === "string" && o.id ? o.id : `import-${slug(title)}-${Date.now().toString(36)}`,
    title,
    artist: typeof o.artist === "string" && o.artist.trim() ? o.artist.trim() : "Artiste inconnu",
    bpm: Number.isFinite(bpm) && bpm > 0 ? bpm : 120,
    difficulty,
    ...(typeof o.audioFile === "string" && o.audioFile ? { audioFile: o.audioFile } : {}),
    ...(Number.isFinite(gap) && gap !== 0 ? { gap } : {}),
    ...(Number.isFinite(Number(o.beatOffset)) && Number(o.beatOffset) > 0 ? { beatOffset: Number(o.beatOffset) } : {}),
    ...(o.studio === true ? { studio: true } : {}),
    notes,
  };
}

export interface UltraStarResult {
  song: Song;
  /** Nom du fichier audio annoncé par #MP3 / #AUDIO (à fournir par l'utilisateur). */
  audioHint?: string;
}

/**
 * Parser UltraStar (.txt).
 *   #TITLE, #ARTIST, #BPM (virgule décimale acceptée), #GAP (ms), #MP3/#AUDIO, #RELATIVE
 *   ": début durée hauteur texte"  note normale   ("*" dorée, "F"/"R"/"G" libre)
 *   "- battement"                   saut de ligne  ("E" = fin)
 * Temps d'un battement UltraStar = 60 / (BPM × 4) s. Hauteur 0 = Do4 (MIDI 60).
 */
export function parseUltraStar(text: string): UltraStarResult {
  const header: Record<string, string> = {};
  const notes: SongNote[] = [];
  let relativeOffset = 0;
  let pendingNewLine = true;
  let bodyStarted = false;
  let prevEndsWithSpace = false;

  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const num = (s: string) => Number(s.replace(",", "."));

  let beatSec = 0;
  let gapSec = 0;
  let relative = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, "");
    if (!line.trim()) continue;
    if (line.startsWith("#") && !bodyStarted) {
      const idx = line.indexOf(":");
      if (idx > 0) header[line.slice(1, idx).trim().toUpperCase()] = line.slice(idx + 1).trim();
      continue;
    }
    if (!bodyStarted) {
      bodyStarted = true;
      const bpm = num(header.BPM ?? "");
      if (!Number.isFinite(bpm) || bpm <= 0) throw new SongParseError("UltraStar : #BPM manquant ou invalide.");
      beatSec = 60 / (bpm * 4);
      gapSec = (num(header.GAP ?? "0") || 0) / 1000;
      relative = (header.RELATIVE ?? "").toLowerCase() === "yes";
    }
    const tag = line[0];
    if (tag === "E") break;
    if (tag === "-") {
      const parts = line.slice(1).trim().split(/\s+/).map(Number);
      if (relative) relativeOffset += parts.length > 1 ? parts[1] : parts[0] || 0;
      pendingNewLine = true;
      continue;
    }
    if (tag === ":" || tag === "*" || tag === "F" || tag === "R" || tag === "G") {
      const m = /^.\s*(-?\d+)\s+(\d+)\s+(-?\d+)\s?(.*)$/.exec(line);
      if (!m) continue;
      const startBeat = Number(m[1]) + (relative ? relativeOffset : 0);
      const lenBeats = Number(m[2]);
      const pitch = Number(m[3]);
      const syl = m[4] ?? "";
      // UltraStar : les mots sont séparés par un espace, placé soit au début de la
      // syllabe (" monde"), soit à la fin de la précédente ("Comme "). Sinon la
      // syllabe se colle à la précédente ; "~" seul = voyelle tenue.
      const wordStart = pendingNewLine || notes.length === 0 || syl.startsWith(" ") || prevEndsWithSpace;
      const core = syl.trim().replace(/^~/, "");
      const lyric = wordStart ? core : `~${core}`;
      prevEndsWithSpace = /\s$/.test(syl);
      const type: NoteType = tag === "*" ? "golden" : tag === ":" ? "normal" : "freestyle";
      notes.push({
        start: round(gapSec + startBeat * beatSec),
        duration: round(Math.max(1, lenBeats) * beatSec),
        midi: Math.max(0, Math.min(127, 60 + pitch)),
        lyric,
        type,
        ...(pendingNewLine ? { newLine: true } : {}),
      });
      pendingNewLine = false;
    }
  }

  if (notes.length === 0) throw new SongParseError("UltraStar : aucune note trouvée.");
  const title = header.TITLE || "Sans titre";
  const artist = header.ARTIST || "Artiste inconnu";
  const bpm = num(header.BPM ?? "120");
  const span = notes[notes.length - 1].start - notes[0].start;
  const density = notes.length / Math.max(1, span);
  const difficulty: Difficulty = density > 3 ? "hard" : density > 1.8 ? "medium" : "easy";
  return {
    song: {
      id: `import-${slug(`${artist}-${title}`)}-${Date.now().toString(36)}`,
      title,
      artist,
      bpm,
      difficulty,
      notes,
      ...(gapSec > 0 ? { beatOffset: round(gapSec) } : {}),
    },
    audioHint: header.AUDIO || header.MP3 || undefined,
  };
}

const round = (x: number) => Math.round(x * 1000) / 1000;
