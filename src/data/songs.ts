import type { Backing, Difficulty, Song, SongNote } from "./types";

/**
 * Les 3 chansons de démo intégrées (paroles et mélodies originales).
 * Elles sont écrites dans une notation compacte puis converties au schéma JSON :
 *   "syllabe/Note/temps"   ex. "soir/E4/1"  (temps = durée en battements)
 *   "~syllabe/..."          syllabe collée à la précédente (même mot)
 *   "_/temps"               silence / respiration
 * Chaque ligne de paroles occupe 2 mesures de 4 temps.
 */

const NOTE_INDEX: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function parseNoteName(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`Note invalide : ${name}`);
  const acc = m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + NOTE_INDEX[m[1]] + acc;
}

interface Section {
  /** Mesure de départ de la section. */
  bar: number;
  lines: string[];
  golden?: string[];
}

interface DemoSpec {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  difficulty: Difficulty;
  sections: Section[];
  backing: Backing;
}

function buildSong(spec: DemoSpec): Song {
  const beat = 60 / spec.bpm;
  const notes: SongNote[] = [];
  for (const section of spec.sections) {
    section.lines.forEach((line, li) => {
      let b = (section.bar + li * 2) * 4;
      let first = true;
      for (const token of line.trim().split(/\s+/)) {
        const parts = token.split("/");
        if (parts[0] === "_") {
          const beats = Number(parts[1]);
          notes.push({ start: b * beat, duration: beats * beat, midi: -1, lyric: "", type: "rest" });
          b += beats;
          continue;
        }
        const [lyric, noteName, beatsStr] = parts;
        const beats = Number(beatsStr);
        const golden = section.golden?.some((g) => g === `${li}:${lyric.replace(/^~/, "")}`) ?? false;
        notes.push({
          start: round(b * beat),
          duration: round(beats * beat),
          midi: parseNoteName(noteName),
          lyric: lyric.replace(/_/g, " "),
          type: golden ? "golden" : "normal",
          ...(first ? { newLine: true } : {}),
        });
        first = false;
        b += beats;
      }
    });
  }
  return {
    id: spec.id,
    title: spec.title,
    artist: spec.artist,
    bpm: spec.bpm,
    difficulty: spec.difficulty,
    notes,
    backing: spec.backing,
    builtin: true,
  };
}

const round = (x: number) => Math.round(x * 1000) / 1000;

const C = [48, 55, 60, 64]; // Do majeur (basse + voicing)
const G = [43, 55, 59, 62];
const Am = [45, 57, 60, 64];
const F = [41, 53, 57, 60];
const Em = [40, 55, 59, 64];
const D = [38, 54, 57, 62];
const Cadd = [48, 55, 60, 64];

const lumiereVerse = [
  "Ce/E4/1 soir/E4/1 la/D4/0.5 vil/C4/0.5 ~le/D4/1 s'al/E4/1 ~lu/G4/1 ~me/E4/1 _/1",
  "Les/E4/1 rues/E4/1 dan/D4/0.5 ~sent/C4/0.5 sous/D4/1 la/E4/1 lu/D4/1 ~ne/C4/1 _/1",
  "J'en/F4/0.5 ~tends/F4/0.5 ton/F4/1 nom/A4/1 dans/G4/1 la/F4/1 bru/E4/1 ~me/D4/1 _/1",
  "Lu/E4/1 ~miè/F4/1 ~re/G4/1 de/A4/1 mi/G4/1 ~nuit/C4/2 _/1",
];
const lumiereChorus = [
  "Bril/G4/1 ~le,/A4/1 bril/G4/1 ~le/E4/1 en/D4/1 ~co/E4/1 ~re/C4/1 _/1",
  "Com/G4/1 ~me/A4/1 u/G4/0.5 ~ne/E4/0.5 é/D4/1 ~toi/E4/1 ~le/F4/1 d'or/E4/1 _/1",
  "Chan/G4/1 ~te_a/A4/1 ~vec/G4/1 moi/E4/1 plus/D4/1 fort/G4/2 _/1",
  "Lu/A4/1 ~miè/G4/1 ~re/E4/1 de/D4/1 mi/D4/1 ~nuit/C4/2 _/1",
];

const routeVerse = [
  "Sur/D4/0.5 la/D4/0.5 rou/G4/1 ~te/G4/0.5 de/A4/0.5 pous/B4/1 ~siè/A4/1 ~re/G4/2 _/1",
  "Je/D4/0.5 mar/G4/0.5 ~che/G4/0.5 seul/A4/1 a/B4/0.5 ~vec/C5/0.5 le/B4/0.5 vent/A4/2 _/2",
  "Le/B4/0.5 so/B4/0.5 ~leil/C5/1 brû/D5/1 ~le/B4/0.5 mes/A4/0.5 pau/G4/1 ~piè/A4/1 ~res/B4/1 _/1",
  "Mais/A4/0.5 je/G4/0.5 chan/E4/1 ~te_en/D4/1 a/E4/0.5 ~van/F#4/0.5 ~çant/G4/3 _/1",
];
const routeChorus = [
  "Hé,/D5/1 hé,/B4/1 la/A4/0.5 rou/G4/0.5 ~te_est/A4/1 lon/B4/1 ~gue/A4/2 _/1",
  "Hé,/D5/1 hé,/B4/1 mon/A4/0.5 cœur/G4/0.5 est/A4/1 fort/E4/3 _/1",
  "Tant/C5/0.5 qu'il/C5/0.5 y/B4/0.5 a/A4/0.5 u/G4/1 ~ne/A4/1 chan/B4/1 ~son/A4/2 _/1",
  "Je/G4/0.5 ne/A4/0.5 suis/B4/1 plus/D5/1 ja/B4/0.5 ~mais/A4/0.5 seul/G4/3 _/1",
];

const neonVerse = [
  "Les/A4/0.5 né/C5/0.5 ~ons/E5/0.5 tom/D5/0.5 ~bent/C5/0.5 en/B4/0.5 cas/A4/1 ~ca/G4/0.5 ~de/A4/2.5 _/0.5",
  "Sur/E4/0.5 ma/A4/0.5 peau/C5/1 des/B4/0.5 é/A4/0.5 ~clats/G4/1 bleus/E4/3 _/1",
  "Le/A4/0.5 ryth/A4/0.5 ~me/C5/0.5 co/E5/0.5 ~gne/D5/1 dans/C5/0.5 mes/B4/0.5 vei/C5/1 ~nes/A4/2 _/1",
  "Plus/G4/0.5 rien/A4/1 ne/B4/0.5 nous/C5/0.5 re/D5/0.5 ~tient/E5/1 ce/D5/0.5 soir/A4/2.5 _/1",
];
const neonChorus = [
  "Cas/E5/0.5 ~ca/E5/0.5 ~de,/D5/0.5 cas/C5/0.5 ~ca/C5/0.5 ~de/B4/0.5 de/A4/0.5 lu/C5/0.5 ~miè/B4/1 ~re/A4/2 _/1",
  "On/A4/0.5 dan/C5/0.5 ~se_à/E5/1 l'en/D5/1 ~vers/A4/4 _/1",
  "Cas/E5/0.5 ~ca/E5/0.5 ~de,/D5/0.5 cas/C5/0.5 ~ca/C5/0.5 ~de/B4/0.5 dans/G4/0.5 la/G4/0.5 nuit/E5/3 _/1",
  "Le/C5/0.5 mon/B4/0.5 ~de_est/A4/1 à/G4/1 nous/A4/4 _/1",
];

export const DEMO_SONGS: Song[] = [
  buildSong({
    id: "demo-pop-01",
    title: "Lumière de Minuit",
    artist: "StageVoice Demo",
    bpm: 100,
    difficulty: "easy",
    sections: [
      { bar: 2, lines: lumiereVerse },
      { bar: 12, lines: lumiereChorus, golden: ["2:fort"] },
      { bar: 22, lines: lumiereChorus, golden: ["2:fort", "3:nuit"] },
    ],
    backing: {
      style: "pop",
      // 2 intro + 8 couplet + 2 pont + 8 refrain + 2 pont + 8 refrain + 2 outro
      chords: [
        C, G,
        C, C, Am, Am, F, F, G, G,
        F, G,
        C, G, Am, F, C, G, F, C,
        F, G,
        C, G, Am, F, C, G, F, C,
        F, Cadd,
      ],
      chorusBars: [12, 22],
    },
  }),
  buildSong({
    id: "demo-folk-02",
    title: "Route de Poussière",
    artist: "StageVoice Demo",
    bpm: 120,
    difficulty: "medium",
    sections: [
      { bar: 2, lines: routeVerse },
      { bar: 12, lines: routeChorus, golden: ["1:fort", "3:seul"] },
      { bar: 22, lines: routeChorus, golden: ["1:fort", "3:seul"] },
    ],
    backing: {
      style: "folk",
      chords: [
        G, D,
        G, G, D, D, Em, C, D, G,
        C, D,
        G, G, Em, Em, C, G, D, G,
        C, D,
        G, G, Em, Em, C, G, D, G,
        C, G,
      ],
      chorusBars: [12, 22],
    },
  }),
  buildSong({
    id: "demo-electro-03",
    title: "Néon Cascade",
    artist: "StageVoice Demo",
    bpm: 128,
    difficulty: "hard",
    sections: [
      { bar: 2, lines: neonVerse },
      { bar: 12, lines: neonChorus, golden: ["2:nuit"] },
      { bar: 22, lines: neonChorus, golden: ["2:nuit", "3:nous"] },
    ],
    backing: {
      style: "electro",
      chords: [
        Am, F,
        Am, Am, F, F, C, C, G, G,
        F, G,
        Am, F, C, G, Am, F, G, Am,
        F, G,
        Am, F, C, G, Am, F, G, Am,
        F, Am,
      ],
      chorusBars: [12, 22],
    },
  }),
];
