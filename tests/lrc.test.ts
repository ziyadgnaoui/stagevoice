import { describe, expect, it } from "vitest";
import { DEMO_SONGS } from "../src/data/songs";
import { isSingable } from "../src/data/types";
import { alignLyrics, alignLyricsTimed } from "../src/transcribe/align";
import { parseLrc } from "../src/transcribe/lrc";
import type { DraftNote } from "../src/transcribe/notes";
import { transcribe } from "../src/transcribe/pipeline";
import { ANALYSIS_SR } from "../src/transcribe/spectrum";
import { parseLyrics } from "../src/transcribe/syllables";
import { mix, renderBacking, renderVoice, rms } from "./helpers/singer";

const note = (start: number, end: number, midi = 60, conf = 0.8): DraftNote => ({ start, end, midi, pitch: midi, conf });

describe("paroles synchronisées (LRC)", () => {
  it("horodatages, métadonnées, décalage, refrains répétés et mots horodatés", () => {
    const lrc = parseLrc(
      [
        "[ti:Ma chanson]",
        "[ar:Mélodie]",
        "[offset:+500]",
        "[00:12.34]Première ligne",
        "[00:20.5][01:02.00]Refrain répété",
        "[00:30.120]<00:30.12>Mot <00:30.60>par <00:31.00>mot",
        "[00:40.00]",
        "texte sans horodatage ignoré",
      ].join("\n"),
    );
    expect(lrc).not.toBeNull();
    expect(lrc!.title).toBe("Ma chanson");
    expect(lrc!.artist).toBe("Mélodie");
    const lines = lrc!.lines;
    expect(lines.map((l) => l.text)).toEqual(["Première ligne", "Refrain répété", "Mot par mot", "", "Refrain répété"]);
    // Décalage +500 ms : les paroles arrivent une demi-seconde plus tôt.
    expect(lines[0].time).toBeCloseTo(11.84, 3);
    expect(lines[1].time).toBeCloseTo(20.0, 3);
    expect(lines[2].time).toBeCloseTo(29.62, 3);
    expect(lines[4].time).toBeCloseTo(61.5, 3);
  });

  it("du texte ordinaire n'est pas de l'LRC", () => {
    expect(parseLrc("Je chante sous la lumière\nEt la nuit danse avec moi")).toBeNull();
    expect(parseLrc("[Refrain]\nOh oh oh")).toBeNull();
    expect(parseLrc("[00:01.00]Une seule ligne")).toBeNull();
  });

  it("une ligne mal détectée ne décale plus les paroles des lignes suivantes", () => {
    // Ligne 2 : la voix a été mal captée (une seule note pour quatre syllabes) ; lignes 1 et 3 parfaites.
    const notes = [note(1, 1.4), note(1.4, 1.8), note(1.8, 2.2), note(4, 4.6), note(7, 7.4), note(7.4, 7.8), note(7.8, 8.2)];
    const lines = [
      { time: 1, text: "la vie est" },
      { time: 4, text: "tout va bien ici" },
      { time: 7, text: "on y va" },
    ];
    const timed = alignLyricsTimed(notes, lines);
    const onLine3 = timed.notes.filter((n) => n.start >= 6.9);
    expect(onLine3.map((n) => n.lyric)).toEqual(["on", "y", "va"]);
    expect(onLine3[0].newLine).toBe(true);
    // Les syllabes de la ligne 2 restent sur sa note (coupée), sans déborder sur la ligne 3.
    const line2 = timed.notes.filter((n) => n.start >= 3.9 && n.start < 6.9);
    expect(line2.length).toBeGreaterThan(0);
    expect(line2.every((n) => n.start >= 4 && n.end <= 4.6 + 1e-9)).toBe(true);
  });

  it("notes avant la première ligne ou dans une pause instrumentale : retirées", () => {
    const notes = [note(0.2, 0.6), note(2, 2.4), note(2.4, 2.8), note(5, 5.5), note(9, 9.4)];
    const r = alignLyricsTimed(notes, [
      { time: 2, text: "bon jour" },
      { time: 4.8, text: "" },
      { time: 9, text: "oui" },
    ]);
    expect(r.notes.map((n) => n.lyric)).toEqual(["bon", "jour", "oui"]);
    expect(r.stats.dropped).toBe(2);
  });
});

describe("« e » muet chanté ou non", () => {
  it("syllabe facultative seulement pour l'alignement", () => {
    expect(parseLyrics("la ville s'allume").map((s) => s.text)).toEqual(["la", "ville", "s'al", "lume"]);
    const sung = parseLyrics("la ville s'allume", { sungMuteE: true });
    expect(sung.map((s) => s.text)).toEqual(["la", "vil", "le", "s'al", "lu", "me"]);
    expect(sung.filter((s) => s.optional).map((s) => s.text)).toEqual(["le", "me"]);
    // Les mots d'une syllabe (le, que, des) ne sont jamais coupés.
    expect(parseLyrics("le monde que tu aimes", { sungMuteE: true }).filter((s) => s.optional).map((s) => s.text)).toEqual(["de", "mes"]);
  });

  it("une note par syllabe chantée : « vil-le » ; moins de notes : « ville » d'un seul tenant", () => {
    const syl = parseLyrics("la ville", { sungMuteE: true });
    const three = alignLyrics([note(0, 0.4), note(0.4, 0.8, 62), note(0.8, 1.2, 64)], syl);
    expect(three.notes.map((n) => n.lyric)).toEqual(["la", "vil", "~le"]);
    const two = alignLyrics([note(0, 0.4), note(0.4, 1.2, 62)], syl);
    expect(two.notes.map((n) => n.lyric)).toEqual(["la", "ville"]);
    expect(two.stats.unplaced).toBe(0);
  });
});

describe("paroles posées sur une chanson de synthèse (non-régression)", () => {
  const SR = ANALYSIS_SR;
  const DUR = 40;
  const norm = (s: string) => s.toLowerCase().replace(/^~/, "").replace(/[^a-zàâäéèêëîïôöûùüÿæœç']/g, "");
  const stamp = (t: number) => `[${String(Math.floor(t / 60)).padStart(2, "0")}:${(t % 60).toFixed(2).padStart(5, "0")}]`;

  function setup(i: number) {
    const ref = DEMO_SONGS[i].notes.filter((n) => isSingable(n) && n.start + n.duration < DUR - 0.5);
    const lines: { start: number; text: string }[] = [];
    for (const n of ref) {
      if (!lines.length || n.newLine) lines.push({ start: n.start, text: "" });
      const l = lines[lines.length - 1];
      l.text += n.lyric.startsWith("~") ? n.lyric.slice(1) : (l.text ? " " : "") + n.lyric;
    }
    return { ref, lines, voice: renderVoice(ref, SR, DUR, { seed: 11 + i }) };
  }
  /** Part des lignes dont la première syllabe tombe sur le bon temps (±0,25 s). */
  function lineScore(lines: { start: number; text: string }[], out: { start: number; lyric: string; newLine?: boolean }[]) {
    const ok = lines.filter((l) => {
      const first = norm(parseLyrics(l.text, { sungMuteE: true })[0].text);
      return out.some((n, k) => (k === 0 || n.newLine) && norm(n.lyric) === first && Math.abs(n.start - l.start) < 0.25);
    }).length;
    return ok / lines.length;
  }
  /** Part des syllabes posées sur une note de référence portant la même syllabe (±0,15 s). */
  function syllableScore(ref: { start: number; lyric: string }[], out: { start: number; lyric: string }[]) {
    const syl = out.filter((n) => n.lyric !== "~");
    return syl.filter((n) => ref.some((r) => norm(r.lyric) === norm(n.lyric) && Math.abs(r.start - n.start) < 0.15)).length / syl.length;
  }

  it("voix seule : les « e » muets chantés tombent sur leurs notes", () => {
    // Mesuré : 1,00 (contre 0,37 quand le « e » muet était toujours collé à la syllabe précédente).
    const { ref, lines, voice } = setup(0);
    const r = transcribe({ voice: { left: voice, right: null, sampleRate: SR } }, { isolated: true, lyrics: lines.map((l) => l.text).join("\n"), snap: false });
    expect(syllableScore(ref, r.notes)).toBeGreaterThanOrEqual(0.95);
    expect(lineScore(lines, r.notes)).toBe(1);
  }, 30000);

  it("mix où la voix est noyée : avec l'LRC, chaque ligne démarre au bon moment", () => {
    const i = 2;
    const { lines, voice } = setup(i);
    const back = renderBacking(DEMO_SONGS[i].bpm, DEMO_SONGS[i].backing!.chords, SR, DUR);
    const m = mix(voice, back, SR, (rms(back.left) / rms(voice)) * 0.5);
    const lrc = lines.map((l) => `${stamp(l.start)}${l.text}`).join("\n");
    const r = transcribe({ voice: { left: m.left, right: m.right, sampleRate: SR } }, { isolated: false, lyrics: lrc, snap: false });
    expect(r.stats.timedLines).toBe(lines.length);
    expect(lineScore(lines, r.notes)).toBe(1);
  }, 30000);
});

describe("LRC d'une autre version du morceau", () => {
  // Notes de référence d'une chanson de démo, comme si la transcription était parfaite.
  const ref = DEMO_SONGS[0].notes.filter((n) => isSingable(n) && n.start < 60);
  const notes: DraftNote[] = ref.map((n) => ({ start: n.start, end: n.start + n.duration, midi: n.midi, pitch: n.midi, conf: 0.9 }));
  const lines: { time: number; text: string }[] = [];
  for (const n of ref) {
    if (!lines.length || n.newLine) lines.push({ time: n.start, text: "" });
    const l = lines[lines.length - 1];
    l.text += n.lyric.startsWith("~") ? n.lyric.slice(1) : (l.text ? " " : "") + n.lyric;
  }
  const firstOfLines = (out: { start: number; newLine?: boolean }[]) => out.filter((n, k) => k === 0 || n.newLine).map((n) => n.start);

  it("LRC qui colle : aucun décalage", () => {
    expect(alignLyricsTimed(notes, lines).shift).toBe(0);
  });

  for (const delta of [2, -3.3, 7.5]) {
    it(`horodatages décalés de ${delta} s : décalage retrouvé, lignes au bon endroit`, () => {
      const r = alignLyricsTimed(notes, lines.map((l) => ({ ...l, time: l.time + delta })));
      expect(r.shift).toBeCloseTo(-delta, 1);
      const starts = firstOfLines(r.notes);
      expect(starts.length).toBe(lines.length);
      starts.forEach((s, i) => expect(Math.abs(s - lines[i].time)).toBeLessThan(0.05));
    });
  }
});
