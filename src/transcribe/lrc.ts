/**
 * Paroles synchronisées au format LRC (« [01:23.45] texte »), très répandu pour les paroles
 * défilantes. Chaque ligne porte l'instant où elle commence : le Studio s'en sert pour caler
 * les syllabes de chaque ligne sur les notes chantées à ce moment-là.
 */

export interface LrcLine {
  /** Début de la ligne (s depuis le début du morceau). */
  time: number;
  /** Texte de la ligne, vide pour une pause instrumentale. */
  text: string;
}

export interface Lrc {
  lines: LrcLine[];
  title?: string;
  artist?: string;
}

const LEAD_STAMP = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const WORD_STAMP = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const META = /^\s*\[([a-z#]+)\s*:([^\]]*)\]\s*$/i;

/** Lit un texte LRC ; null si ce n'est pas de l'LRC (moins de deux lignes horodatées avec du texte). */
export function parseLrc(text: string): Lrc | null {
  const lines: LrcLine[] = [];
  let offset = 0;
  let title: string | undefined;
  let artist: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const meta = META.exec(raw);
    if (meta) {
      const key = meta[1].toLowerCase();
      const value = meta[2].trim();
      if (key === "ti" && value) title = value;
      else if (key === "ar" && value) artist = value;
      else if (key === "offset") {
        // Décalage global en millisecondes : positif = paroles plus tôt.
        const ms = Number(value);
        if (Number.isFinite(ms)) offset = ms / 1000;
      }
      continue;
    }
    // Une ligne peut porter plusieurs horodatages (refrain répété) : « [00:10.00][01:20.00] texte ».
    const times: number[] = [];
    let rest = raw;
    for (let m = LEAD_STAMP.exec(rest); m; m = LEAD_STAMP.exec(rest)) {
      const frac = m[3] ? Number(m[3]) / 10 ** m[3].length : 0;
      times.push(Number(m[1]) * 60 + Number(m[2]) + frac);
      rest = rest.slice(m[0].length);
    }
    if (!times.length) continue;
    // LRC enrichi : horodatages par mot « <00:12.30> », ignorés.
    const words = rest.replace(WORD_STAMP, " ").replace(/\s+/g, " ").trim();
    for (const t of times) lines.push({ time: Math.max(0, t - offset), text: words });
  }
  lines.sort((a, b) => a.time - b.time);
  if (lines.filter((l) => l.text).length < 2) return null;
  return { lines, title, artist };
}
