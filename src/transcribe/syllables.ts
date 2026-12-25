/**
 * Découpage de paroles en syllabes chantées (règles orthographiques du français,
 * correctes la plupart du temps pour l'anglais aussi) :
 * - une consonne entre deux voyelles part avec la syllabe suivante (a-mour) ;
 * - deux consonnes se séparent (par-tir) sauf groupes inséparables (bl, cr, ch, gn, qu…) ;
 * - le « e » muet final se chante avec la syllabe précédente (mon-de -> monde).
 */
export interface Syllable {
  text: string;
  /** Première syllabe d'un mot (un espace la précède à l'affichage). */
  wordStart: boolean;
  /** Première syllabe d'une ligne de paroles. */
  lineStart: boolean;
  /** « e » muet final (vil-le, lu-ne) : chanté sur sa propre note ou non, selon la mélodie. */
  optional?: boolean;
}

const VOWELS = new Set("aeiouyàâäéèêëîïôöûùüÿæœ".split(""));
const HIATUS_START = new Set(["ï", "ü", "ë"]);
const INSEPARABLE = new Set(["bl", "cl", "fl", "gl", "pl", "br", "cr", "dr", "fr", "gr", "kr", "pr", "tr", "vr", "ch", "ph", "th", "gn", "qu", "gu", "wh", "sh"]);
const APOS = /['’]/;

function isLetter(ch: string): boolean {
  return /\p{L}/u.test(ch) || APOS.test(ch);
}

/** Marque les voyelles (true) d'un mot en minuscules, en tenant compte de qu/gu et du y. */
function vowelMask(w: string): boolean[] {
  const m: boolean[] = [];
  for (let i = 0; i < w.length; i++) {
    const ch = w[i];
    let v = VOWELS.has(ch);
    if (ch === "u" && i > 0 && (w[i - 1] === "q" || (w[i - 1] === "g" && /[eéèêiîy]/.test(w[i + 1] ?? "")))) v = false;
    // y devant une voyelle, en début de mot ou entre deux voyelles, est une consonne (yeux, pa-yer).
    if (ch === "y" && VOWELS.has(w[i + 1] ?? "") && (i === 0 || VOWELS.has(w[i - 1]))) v = false;
    m.push(v);
  }
  return m;
}

/** Syllabes d'un mot sans ponctuation. */
export function syllabifyWord(word: string): string[] {
  const { parts, muteTail } = splitWord(word);
  // « e » muet final (e, es) : chanté avec la syllabe précédente.
  if (muteTail) {
    const tail = parts.pop()!;
    parts[parts.length - 1] += tail;
  }
  return parts;
}

/** Découpe brute d'un mot ; muteTail = la dernière syllabe est un « e » muet (le, ne, res…). */
function splitWord(word: string): { parts: string[]; muteTail: boolean } {
  const w = word.toLowerCase();
  const isV = vowelMask(w);
  // Noyaux vocaliques : suites de voyelles, coupées sur les hiatus (é+voyelle, ï, ü, ë).
  const nuclei: [number, number][] = [];
  for (let i = 0; i < w.length; ) {
    if (!isV[i]) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < w.length && isV[j] && !HIATUS_START.has(w[j]) && w[j - 1] !== "é" && !(w[j] === "é")) j++;
    nuclei.push([i, j]);
    i = j;
  }
  if (nuclei.length <= 1) return { parts: [word], muteTail: false };
  const cuts: number[] = [];
  for (let k = 0; k + 1 < nuclei.length; k++) {
    const c0 = nuclei[k][1];
    const c1 = nuclei[k + 1][0];
    const cluster = w.slice(c0, c1);
    let cut: number;
    const ap = cluster.search(APOS);
    if (ap >= 0) {
      // L'élision s'attache à la voyelle suivante : aujour-d'hui.
      cut = c0 + Math.max(0, ap - 1);
    } else if (cluster.length === 0) cut = c1;
    else if (cluster.length === 1) cut = c0;
    else if (INSEPARABLE.has(cluster.slice(-2))) cut = c1 - 2;
    else cut = c1 - 1;
    cuts.push(cut);
  }
  const parts: string[] = [];
  let prev = 0;
  for (const c of cuts) {
    parts.push(word.slice(prev, c));
    prev = c;
  }
  parts.push(word.slice(prev));
  const kept = parts.filter((p) => p.length > 0);
  const last = kept[kept.length - 1].toLowerCase();
  const muteTail = kept.length >= 2 && /^[^aeiouyàâäéèêëîïôöûùüÿæœ]*e?s?$/.test(last) && /e/.test(last) && !/[éèê]/.test(last);
  return { parts: kept, muteTail };
}

/**
 * Découpe un « mot » brut (avec ponctuation, traits d'union) en syllabes affichables.
 * sungMuteE : le « e » muet final devient une syllabe facultative (pour l'alignement sur la mélodie).
 */
function syllabifyToken(token: string, sungMuteE = false): { text: string; optional: boolean }[] {
  const out: { text: string; optional: boolean }[] = [];
  const pieces = token.split(/(?<=-)/); // peut-être -> ["peut-", "être"]
  for (const piece of pieces) {
    let a = 0;
    let b = piece.length;
    while (a < b && !isLetter(piece[a])) a++;
    while (b > a && !isLetter(piece[b - 1])) b--;
    const core = piece.slice(a, b);
    if (!core) {
      if (out.length) out[out.length - 1].text += piece;
      else if (piece.trim()) out.push({ text: piece, optional: false });
      continue;
    }
    const split = splitWord(core);
    const syl = sungMuteE || !split.muteTail ? split.parts : syllabifyWord(core);
    const optionalLast = sungMuteE && split.muteTail;
    syl[0] = piece.slice(0, a) + syl[0];
    syl[syl.length - 1] += piece.slice(b);
    syl.forEach((text, i) => out.push({ text, optional: optionalLast && i === syl.length - 1 }));
  }
  return out;
}

/** Texte libre (une ligne par phrase chantée) -> syllabes. Ignore les repères [Refrain], (x2)… */
export function parseLyrics(text: string, opts: { sungMuteE?: boolean } = {}): Syllable[] {
  const out: Syllable[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\[[^\]]*\]/g, " ").replace(/\((?:x|×)\s*\d+\)/gi, " ").trim();
    if (!line) continue;
    let lineStart = true;
    for (const token of line.split(/\s+/)) {
      // Ponctuation isolée (« ! », « … ») : rattachée à la syllabe précédente.
      if (![...token].some(isLetter)) {
        if (out.length && !lineStart) out[out.length - 1].text += ` ${token}`;
        continue;
      }
      const syl = syllabifyToken(token, opts.sungMuteE);
      syl.forEach((s, i) => {
        out.push({ text: s.text, wordStart: i === 0, lineStart, ...(s.optional ? { optional: true } : {}) });
        lineStart = false;
      });
    }
  }
  return out;
}

/** Nombre de syllabes d'un texte (pratique pour l'interface). */
export function countSyllables(text: string): number {
  return parseLyrics(text).length;
}
