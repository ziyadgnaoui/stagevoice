import { describe, expect, it } from "vitest";
import { buildLyricLines, syllableText } from "../src/data/lyrics";
import { parseSongJson, parseUltraStar } from "../src/data/parsers";
import { DEMO_SONGS } from "../src/data/songs";
import { songDuration } from "../src/data/types";

describe("chansons de démo", () => {
  it("contient 3 chansons de difficultés différentes", () => {
    expect(DEMO_SONGS.map((s) => s.difficulty)).toEqual(["easy", "medium", "hard"]);
  });
  for (const song of DEMO_SONGS) {
    it(`${song.title} : notes ordonnées, sans chevauchement, lignes de 2 mesures`, () => {
      const beat = 60 / song.bpm;
      for (let i = 1; i < song.notes.length; i++) {
        const a = song.notes[i - 1];
        expect(song.notes[i].start).toBeGreaterThanOrEqual(a.start + a.duration - 2e-3);
      }
      const lines = buildLyricLines(song);
      expect(lines.length).toBe(12);
      for (const l of lines) expect(l.end - l.start).toBeLessThanOrEqual(8 * beat + 1e-3);
      expect(songDuration(song)).toBeLessThanOrEqual(song.backing!.chords.length * 4 * beat);
    });
  }
});

describe("parser JSON", () => {
  it("lit l'exemple du cahier des charges", () => {
    const s = parseSongJson({
      id: "demo-pop-01", title: "Lumière de Minuit", artist: "Synth Demo", bpm: 110, difficulty: "easy",
      notes: [
        { start: 1.0, duration: 0.6, midi: 60, lyric: "Ce", type: "normal" },
        { start: 1.6, duration: 0.4, midi: 62, lyric: "soir", type: "normal" },
        { start: 2.0, duration: 1.0, midi: -1, lyric: "", type: "rest" },
      ],
    });
    expect(s.notes).toHaveLength(3);
    expect(s.notes[2].type).toBe("rest");
  });
  it("refuse un fichier sans notes", () => {
    expect(() => parseSongJson('{"title":"x","notes":[]}')).toThrow();
  });
});

describe("parser UltraStar", () => {
  const txt = [
    "#TITLE:Essai",
    "#ARTIST:Moi",
    "#MP3:essai.mp3",
    "#BPM:150",
    "#GAP:1000",
    ": 0 4 0 Bon",
    ": 4 4 2 jour",
    "* 8 8 4  monde",
    "- 18",
    "F 20 4 0 hé",
    "E",
  ].join("\n");
  it("convertit battements, hauteurs et syllabes", () => {
    const { song, audioHint } = parseUltraStar(txt);
    expect(audioHint).toBe("essai.mp3");
    expect(song.title).toBe("Essai");
    const beat = 60 / (150 * 4);
    expect(song.notes[0].start).toBeCloseTo(1);
    expect(song.notes[1].start).toBeCloseTo(1 + 4 * beat);
    expect(song.notes[0].midi).toBe(60);
    expect(song.notes[2].midi).toBe(64);
    expect(song.notes[2].type).toBe("golden");
    expect(song.notes[3].type).toBe("freestyle");
    expect(song.notes[3].newLine).toBe(true);
    expect(syllableText(song.notes[1])).toBe("jour");
    expect(song.notes[1].lyric.startsWith("~")).toBe(true);
    expect(song.notes[2].lyric).toBe("monde");
    expect(buildLyricLines(song)).toHaveLength(2);
  });
});

describe("parser UltraStar : espaces en fin de syllabe", () => {
  it("sépare les mots quand l'espace termine la syllabe précédente", () => {
    const txt = ["#TITLE:T", "#ARTIST:A", "#BPM:200", "#GAP:0", ": 0 2 2 Comme ", ": 5 5 3 si ", "- 12", ": 25 1 2 J'n'e", ": 27 1 3 ~", ": 31 5 2 xis", ": 39 4 2 tais ", ": 48 3 0 pas ", "E"].join("\n");
    const { song } = parseUltraStar(txt);
    const lines = buildLyricLines(song).map((l) =>
      l.noteIdx.map((i, k) => (k > 0 && !song.notes[i].lyric.startsWith("~") ? " " : "") + syllableText(song.notes[i])).join(""),
    );
    expect(lines).toEqual(["Comme si", "J'n'existais pas"]);
  });
});
