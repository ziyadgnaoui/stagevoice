import { useEffect, useMemo, useRef, useState } from "react";
import { resumeAudio } from "../../audio/context";
import { estimatedLatency } from "../../audio/latency";
import { noteName } from "../../audio/pitchMath";
import { ensureMic, mic } from "../../game/devices";
import { readAudio, storeAudio } from "../../game/persist";
import { useTrophies } from "../../game/progress";
import { useGame } from "../../game/store";
import type { Song } from "../../data/types";
import { placeLyrics, type LyricNote } from "../../transcribe/align";
import { parseLrc } from "../../transcribe/lrc";
import { decodeForAnalysis, runTranscription } from "../../transcribe/client";
import { toSong, type TranscribeStage } from "../../transcribe/pipeline";
import { parseLyrics, type Syllable } from "../../transcribe/syllables";
import { songToJson, songToUltraStar } from "../../transcribe/ultrastar";
import { dictationToNotes, type DictationSample } from "../../studio/dictation";
import { StudioPreview } from "../../studio/preview";
import { useStudio, withIds, type StudioNote } from "../../studio/store";
import { Button, Panel } from "../common";
import { downloadBlob, safeFileName } from "../download";
import { PianoRoll, type TapState } from "./PianoRoll";

const STAGES: Record<TranscribeStage, { label: string; from: number; to: number }> = {
  spectre: { label: "Analyse du spectre (voix au centre, batterie écartée)", from: 0.05, to: 0.4 },
  melodie: { label: "Suivi de la mélodie chantée", from: 0.4, to: 0.78 },
  tempo: { label: "Détection du tempo", from: 0.78, to: 0.86 },
  notes: { label: "Découpage en notes", from: 0.86, to: 0.95 },
  paroles: { label: "Placement des paroles", from: 0.95, to: 1 },
};

const AUDIO_EXT = /\.(mp3|wav|ogg|oga|m4a|aac|flac|webm|opus)$/i;

function guessMeta(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
  const m = base.split(/\s+-\s+/);
  return m.length >= 2 ? { artist: m[0], title: m.slice(1).join(" - ") } : { artist: "", title: base };
}

function download(name: string, text: string, type: string) {
  downloadBlob(name, new Blob([text], { type }));
}

/** Écran « Studio de création » : MP3 -> partition, puis édition. */
export function Studio() {
  const hasSource = useStudio((s) => !!s.source);
  return <div className="pointer-events-auto absolute inset-0 bg-[#07040d]/88 backdrop-blur-sm">{hasSource ? <Editor /> : <ImportPanel />}</div>;
}

interface Progress {
  label: string;
  p: number;
}

/** Analyse un fichier (et éventuellement une piste voix) puis ouvre l'éditeur. */
async function analyzeAndOpen(
  p: { main: File | { name: string; bytes: ArrayBuffer }; vocals: File | null; mainIsVocals: boolean; lyrics: string; snap: boolean; style?: "sung" | "rap"; title: string; artist: string; existing?: Song },
  onProgress: (pr: Progress) => void,
) {
  const mainBytes = p.main instanceof File ? await p.main.arrayBuffer() : p.main.bytes;
  onProgress({ label: "Décodage du fichier audio", p: 0.02 });
  const main = await decodeForAnalysis(mainBytes);
  let voice = main.channels;
  let mix = null;
  let isolated = p.mainIsVocals;
  if (p.vocals) {
    onProgress({ label: "Décodage de la piste voix", p: 0.04 });
    voice = (await decodeForAnalysis(await p.vocals.arrayBuffer())).channels;
    mix = main.channels;
    isolated = true;
  }
  const result = await runTranscription({ voice, mix }, { isolated, lyrics: p.existing ? "" : p.lyrics, snap: p.snap, style: p.style ?? "sung" }, (stage, x) => {
    const s = STAGES[stage];
    onProgress({ label: s.label, p: s.from + (s.to - s.from) * x });
  });
  const name = p.main.name;
  const ext = (name.match(AUDIO_EXT)?.[1] ?? "mp3").toLowerCase();
  const url = URL.createObjectURL(new Blob([mainBytes]));
  const existing = p.existing;
  useStudio.getState().open({
    source: { name, ext, bytes: mainBytes, url },
    meta: {
      title: existing?.title ?? p.title,
      artist: existing?.artist ?? p.artist,
      bpm: existing?.bpm ?? Math.round(result.bpm * 100) / 100,
      beatOffset: existing?.beatOffset ?? result.beatOffset,
      keyName: result.key.name,
      tuningCents: result.tuningCents,
    },
    contour: result.contour,
    duration: main.duration,
    notes: existing
      ? existing.notes
          .filter((n) => n.type !== "rest" && n.midi >= 0)
          .map((n) => ({ start: n.start, end: n.start + n.duration, midi: n.midi, pitch: n.midi, conf: 1, lyric: n.lyric, newLine: n.newLine, type: n.type }))
      : result.notes,
    lyrics: p.lyrics,
    editingSongId: existing?.id ?? null,
    intro: result.stats.lyricsShift ? `Paroles .lrc recalées de ${formatShift(result.stats.lyricsShift)} pour coller à la voix (fichier d'une autre version du morceau ?).` : null,
  });
  return result;
}

/** « +1,25 s » / « -0,4 s ». */
function formatShift(s: number): string {
  return `${s > 0 ? "+" : ""}${s.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} s`;
}

/** Ouvre une chanson de la bibliothèque dans le studio (il faut son fichier audio). */
export async function openSongInStudio(song: Song, onProgress: (pr: Progress) => void): Promise<void> {
  if (!song.audioFile) throw new Error("Cette chanson n'a pas de fichier audio associé.");
  const bytes = await readAudio(song.audioFile);
  if (!bytes) throw new Error("Fichier audio introuvable (dans le navigateur, il n'est conservé que pendant la session).");
  await analyzeAndOpen({ main: { name: song.audioFile, bytes }, vocals: null, mainIsVocals: false, lyrics: "", snap: false, title: song.title, artist: song.artist, existing: song }, onProgress);
}

function ImportPanel() {
  const go = useGame((s) => s.go);
  const [main, setMain] = useState<File | null>(null);
  const [vocals, setVocals] = useState<File | null>(null);
  const [mainIsVocals, setMainIsVocals] = useState(false);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [snap, setSnap] = useState(true);
  const [style, setStyle] = useState<"sung" | "rap">("sung");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const syllables = useMemo(() => parseLyrics(lyrics).length, [lyrics]);
  const lrcLines = useMemo(() => parseLrc(lyrics)?.lines.filter((l) => l.text).length ?? 0, [lyrics]);

  /** Paroles depuis un fichier texte ou LRC (titre et artiste repris des balises [ti:] / [ar:]). */
  const loadLyricsFile = async (f: File | null) => {
    if (!f) return;
    if (f.size > 512 * 1024) return setError("Fichier de paroles trop gros (512 Ko maximum).");
    const text = await f.text();
    setLyrics(text);
    const lrc = parseLrc(text);
    if (lrc?.title && !title) setTitle(lrc.title);
    if (lrc?.artist && !artist) setArtist(lrc.artist);
  };

  const pickMain = (f: File | null) => {
    setMain(f);
    if (f) {
      const g = guessMeta(f.name);
      if (!title) setTitle(g.title);
      if (!artist) setArtist(g.artist);
    }
  };

  const run = async () => {
    if (!main) return;
    setError(null);
    setProgress({ label: "Lecture du fichier", p: 0 });
    try {
      await analyzeAndOpen({ main, vocals, mainIsVocals, lyrics, snap, style, title, artist }, setProgress);
    } catch (e) {
      setError(`Analyse impossible : ${(e as Error).message || e}. Formats conseillés : MP3, WAV, OGG.`);
      setProgress(null);
    }
  };

  return (
    <div className="flex h-full items-center justify-center p-6">
      <Panel className="max-h-full w-[min(64rem,100%)] overflow-y-auto">
        <div className="mb-5 flex items-start justify-between gap-6">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.3em] text-fuchsia-300/80">Studio de création</div>
            <h2 className="text-3xl font-black tracking-tight">Transforme un MP3 en partition jouable</h2>
            <p className="mt-2 max-w-2xl text-sm text-white/65">
              Le studio écoute le morceau, retrouve la mélodie chantée, son tempo et sa tonalité, découpe les notes et pose les paroles dessus.
              Tu peux ensuite tout vérifier et corriger dans l'éditeur, puis chanter ta création.
            </p>
          </div>
          <Button variant="ghost" onClick={() => go("menu")}>Retour</Button>
        </div>

        {progress ? (
          <div className="space-y-4 py-10">
            <div className="text-center text-lg font-semibold">{progress.label}…</div>
            <div className="mx-auto h-3 w-full max-w-xl overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-cyan-400 transition-[width] duration-200" style={{ width: `${Math.round(progress.p * 100)}%` }} />
            </div>
            <div className="text-center font-mono text-sm text-white/50">{Math.round(progress.p * 100)} %</div>
            <p className="text-center text-xs text-white/45">L'analyse tourne en tâche de fond (quelques secondes par minute de musique).</p>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-4">
              <FileField label="Morceau (MP3, WAV, OGG, M4A, FLAC)" file={main} onPick={pickMain} required />
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={mainIsVocals} onChange={(e) => setMainIsVocals(e.target.checked)} disabled={!!vocals} />
                <span>Ce fichier est déjà une voix seule (a cappella)</span>
              </label>
              <FileField label="Piste voix isolée (facultatif, recommandé)" file={vocals} onPick={setVocals} />
              <p className="text-xs leading-relaxed text-white/50">
                Astuce fiabilité : une piste voix seule, obtenue avec un séparateur de voix (par exemple le logiciel libre
                Ultimate Vocal Remover), donne une détection quasi parfaite. Le jeu continuera d'utiliser le morceau complet pour la musique.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <TextField label="Titre" value={title} onChange={setTitle} />
                <TextField label="Artiste" value={artist} onChange={setArtist} />
              </div>
              <div>
                <div className="mb-1 text-sm font-semibold">Style du chant</div>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Style du chant">
                  {(
                    [
                      ["sung", "🎤 Chant", "Notes jugées sur la justesse et le rythme"],
                      ["rap", "🎙️ Rap", "Syllabes jugées sur le rythme (flow), pas sur la hauteur"],
                    ] as const
                  ).map(([id, name, hint]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={style === id}
                      onClick={() => setStyle(id)}
                      className={`rounded-xl border px-3 py-2 text-left transition ${style === id ? "border-fuchsia-400 bg-fuchsia-500/15" : "border-white/15 bg-white/5 hover:bg-white/10"}`}
                    >
                      <div className="text-sm font-bold">{name}</div>
                      <div className="text-[11px] leading-snug text-white/55">{hint}</div>
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
                Aligner les notes sur le tempo (partition plus lisible)
              </label>
            </div>
            <div className="flex flex-col">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-sm font-semibold">Paroles (facultatif)</label>
                <label className="cursor-pointer text-xs text-cyan-300 hover:text-cyan-200">
                  📄 Ouvrir un fichier .lrc ou .txt
                  <input
                    type="file"
                    accept=".lrc,.txt,text/plain"
                    className="hidden"
                    aria-label="Fichier de paroles"
                    onChange={(e) => {
                      void loadLyricsFile(e.target.files?.[0] ?? null);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              <textarea
                className="min-h-[14rem] flex-1 rounded-xl border border-white/15 bg-black/40 p-3 text-sm outline-none focus:border-fuchsia-400"
                placeholder={"Une ligne par phrase chantée, par exemple :\nJe chante sous la lumière\nEt la nuit danse avec moi\n\nParoles synchronisées acceptées (.lrc) :\n[00:12.40] Je chante sous la lumière"}
                value={lyrics}
                onChange={(e) => setLyrics(e.target.value)}
              />
              <div className="mt-1 text-xs text-white/50">
                {lrcLines
                  ? `Paroles synchronisées (LRC) : ${lrcLines} lignes, chacune sera calée sur son horodatage. Plus fiable sur un morceau chargé.`
                  : syllables
                    ? `${syllables} syllabes : elles seront posées automatiquement sur les notes.`
                    : "Sans paroles, chaque note affichera ♪ (tu pourras les ajouter ensuite)."}
              </div>
            </div>
          </div>
        )}
        {error && <div className="mt-4 rounded-lg bg-red-500/15 px-4 py-2 text-sm text-red-200">{error}</div>}
        {!progress && (
          <div className="sticky -bottom-6 -mx-6 mt-6 flex items-center justify-between gap-4 rounded-b-2xl bg-[#0d0a18]/95 px-6 py-3 backdrop-blur">
            <div className="text-xs text-white/45">Tout se passe sur ton ordinateur : aucun fichier n'est envoyé sur Internet.</div>
            <Button disabled={!main} onClick={() => void run()}>Analyser le morceau</Button>
          </div>
        )}
      </Panel>
    </div>
  );
}

function FileField({ label, file, onPick, required }: { label: string; file: File | null; onPick: (f: File | null) => void; required?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">
        {label} {required && <span className="text-fuchsia-300">*</span>}
      </span>
      <span className="flex items-center gap-3 rounded-xl border border-dashed border-white/25 bg-white/5 px-4 py-3 hover:border-fuchsia-400/70">
        <span className="rounded-lg bg-white/10 px-3 py-1 text-sm">Choisir…</span>
        <span className="truncate text-sm text-white/70">{file ? file.name : "Aucun fichier"}</span>
        {file && (
          <button
            className="ml-auto text-white/50 hover:text-white"
            onClick={(e) => {
              e.preventDefault();
              onPick(null);
            }}
          >
            ✕
          </button>
        )}
      </span>
      <input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac" className="hidden" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
    </label>
  );
}

function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold">{label}</span>
      <input className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 outline-none focus:border-fuchsia-400" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

function Editor() {
  const st = useStudio();
  const game = useGame();
  const [preview, setPreview] = useState<StudioPreview | null>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [musicVol, setMusicVol] = useState(0.8);
  const [guideVol, setGuideVol] = useState(0.25);
  const [tapMode, setTapMode] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const tap = useRef<TapState>({ downAt: null });
  const tapSyl = useRef<{ list: Syllable[]; index: number }>({ list: [], index: 0 });
  const [, bump] = useState(0);
  const lyricInput = useRef<HTMLInputElement>(null);
  const [dictating, setDictating] = useState(false);
  const [notice, setNotice] = useState<string | null>(() => useStudio.getState().intro);
  const dict = useRef<{ samples: DictationSample[]; timer: number }>({ samples: [], timer: 0 });

  /** Dictée vocale : chanter par-dessus le morceau, le studio écrit les notes. */
  const startDictation = async () => {
    if (!preview || dictating) return;
    setNotice(null);
    try {
      await resumeAudio();
      await ensureMic();
    } catch (e) {
      setNotice(`Micro indisponible (${(e as Error).message}). Vérifie la calibration du micro.`);
      return;
    }
    setTapMode(false);
    const s = useGame.getState().settings;
    const latency = estimatedLatency() + s.latencyMs / 1000;
    dict.current.samples = [];
    const trail: { t: number; midi: number }[] = [];
    tap.current.trail = trail;
    setDictating(true);
    // Relevés à intervalle fixe (~70 par seconde), indépendants de la fluidité de l'affichage.
    window.clearInterval(dict.current.timer);
    dict.current.timer = window.setInterval(() => {
      if (!preview.playing) return;
      const v = mic.sample();
      const t = preview.time - latency;
      dict.current.samples.push({ t, midi: v.midi, db: v.db });
      if (v.midi !== null) {
        trail.push({ t, midi: v.midi });
        if (trail.length > 1500) trail.shift();
      }
    }, 14);
    try {
      await preview.play(Math.max(0, preview.time - 1));
    } catch (e) {
      window.clearInterval(dict.current.timer);
      setDictating(false);
      tap.current.trail = undefined;
      setNotice(`Lecture impossible (${(e as Error).message}).`);
    }
  };

  const stopDictation = () => {
    window.clearInterval(dict.current.timer);
    setDictating(false);
    preview?.pause();
    tap.current.trail = undefined;
    // Le tout début peut tomber avant 0 s une fois la latence retirée.
    const samples = dict.current.samples.filter((x) => x.t >= 0);
    dict.current.samples = [];
    const notes = dictationToNotes(samples);
    if (!notes.length) {
      setNotice(
        samples.some((x) => x.midi !== null)
          ? "Voix trop instable pour écrire des notes : chante des notes un peu plus tenues."
          : "Aucune voix détectée : vérifie le micro et son seuil de bruit (Calibrer le micro).",
      );
      return;
    }
    const a = notes[0].start;
    const b = notes[notes.length - 1].end;
    const s = useStudio.getState();
    const kept = s.notes.filter((n) => n.end <= a || n.start >= b);
    let merged: LyricNote[] = [...kept, ...notes.map((n) => ({ ...n, lyric: "♪" }))].sort((x, y) => x.start - y.start);
    // Toute la chanson redictée : on repose les paroles automatiquement.
    const syl = parseLyrics(s.lyrics);
    const full = kept.length === 0 && syl.length > 0;
    if (full) merged = placeLyrics(merged, s.lyrics).notes;
    const next = withIds(merged);
    s.commit(
      next,
      next.filter((n) => n.start >= a - 1e-6 && n.end <= b + 1e-6).map((n) => n.id),
    );
    useTrophies.getState().unlock("dictation");
    setNotice(
      `${notes.length} notes dictées (${a.toFixed(1)} s → ${b.toFixed(1)} s). ` +
        (full ? "Paroles reposées. " : syl.length ? "« Paroles… » pour reposer les paroles. " : "") +
        "Ctrl+Z pour annuler.",
    );
  };
  const stopDictationRef = useRef(stopDictation);
  stopDictationRef.current = stopDictation;
  useEffect(() => () => window.clearInterval(dict.current.timer), []);

  useEffect(() => {
    const p = new StudioPreview(st.source!.url);
    setPreview(p);
    const onEnd = () => setPlaying(false);
    p.audio.addEventListener("pause", onEnd);
    p.audio.addEventListener("play", () => setPlaying(true));
    return () => p.dispose();
    // L'aperçu dépend uniquement du fichier ouvert.
  }, [st.source?.url]);

  useEffect(() => preview?.setRate(rate), [preview, rate]);
  useEffect(() => preview?.setMusicVolume(musicVol), [preview, musicVol]);
  useEffect(() => preview?.setGuideVolume(guideVol), [preview, guideVol]);

  const togglePlay = () => {
    if (!preview) return;
    if (preview.playing) preview.pause();
    else void preview.play();
  };

  const startTap = () => {
    tapSyl.current = { list: parseLyrics(st.lyrics), index: 0 };
    // Reprend après la dernière syllabe déjà placée avant la tête de lecture.
    if (preview && tapSyl.current.list.length) {
      const before = st.notes.filter((n) => n.end <= preview.time && n.lyric !== "~" && n.lyric !== "♪").length;
      tapSyl.current.index = Math.min(before, tapSyl.current.list.length);
    }
    setTapMode(true);
    if (preview && !preview.playing) void preview.play(Math.max(0, preview.time - 2));
  };

  const finishTap = (end: number) => {
    const start = tap.current.downAt;
    tap.current.downAt = null;
    if (start === null || !preview) return;
    const e = Math.max(end, start + 0.08);
    const s = useStudio.getState();
    // Hauteur : médiane de la ligne mélodique détectée sous la frappe.
    let midi = 60;
    const c = s.contour;
    if (c) {
      const vals: number[] = [];
      for (let f = Math.floor(start * c.fps); f < Math.ceil(e * c.fps) && f < c.raw.length; f++) {
        const m = Number.isFinite(c.midi[f]) ? c.midi[f] : c.raw[f];
        if (Number.isFinite(m)) vals.push(m);
      }
      vals.sort((a, b) => a - b);
      if (vals.length) midi = Math.round(vals[vals.length >> 1]);
    }
    const syl = tapSyl.current.list[tapSyl.current.index];
    if (syl) tapSyl.current.index++;
    const lyric = syl ? (syl.wordStart ? syl.text : `~${syl.text}`) : "♪";
    const kept = s.notes.filter((n) => n.end <= start || n.start >= e);
    const [note] = withIds([{ start, end: e, midi, pitch: midi, conf: 1, lyric, ...(syl?.lineStart ? { newLine: true } : {}) }]);
    s.commit([...kept, note], [note.id]);
    bump((x) => x + 1);
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) {
        if (e.key === "Escape") (e.target as HTMLElement).blur();
        return;
      }
      const s = useStudio.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      if (dictating && (e.code === "Space" || e.key === "Escape")) {
        e.preventDefault();
        stopDictationRef.current();
        return;
      }
      if (tapMode && e.code === "Space") {
        e.preventDefault();
        if (!e.repeat && preview?.playing) tap.current.downAt = preview.time;
        return;
      }
      const step = 60 / s.meta.bpm / 4;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        s.removeSelected();
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        s.transpose((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 12 : 1));
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        s.nudge((e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? step : 0.01));
      } else if (ctrl && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (ctrl && e.key.toLowerCase() === "y") {
        e.preventDefault();
        s.redo();
      } else if (ctrl && e.key.toLowerCase() === "a") {
        e.preventDefault();
        s.select(s.notes.map((n) => n.id));
      } else if (!ctrl && e.key.toLowerCase() === "s") s.splitAt(preview ? preview.time : null);
      else if (!ctrl && e.key.toLowerCase() === "m") s.mergeNext();
      else if (!ctrl && e.key.toLowerCase() === "g") s.setType("golden");
      else if (!ctrl && e.key.toLowerCase() === "f") s.setType("freestyle");
      else if (!ctrl && e.key.toLowerCase() === "l") s.toggleNewLine();
      else if ((e.key === "d" || e.key === "D") && !ctrl) {
        e.preventDefault();
        nextDoubtful();
      } else if (e.key === "Tab") {
        e.preventDefault();
        const i = s.notes.findIndex((n) => s.selected.includes(n.id));
        const j = i < 0 ? 0 : Math.max(0, Math.min(s.notes.length - 1, i + (e.shiftKey ? -1 : 1)));
        const n = s.notes[j];
        if (n) {
          s.select([n.id]);
          preview?.seek(n.start);
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        lyricInput.current?.focus();
        lyricInput.current?.select();
      } else if (e.key === "Home") preview?.seek(0);
    };
    const up = (e: KeyboardEvent) => {
      if (tapMode && e.code === "Space" && preview) {
        e.preventDefault();
        finishTap(preview.time);
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  });

  const selectedNotes = st.notes.filter((n) => st.selected.includes(n.id));
  const one: StudioNote | undefined = selectedNotes.length === 1 ? selectedNotes[0] : undefined;
  const lowConf = st.notes.filter((n) => n.conf < 0.5).length;

  /** Passe à la prochaine note peu sûre (après la sélection ou la tête de lecture) et la fait écouter. */
  function nextDoubtful() {
    const s = useStudio.getState();
    const doubtful = s.notes.filter((n) => n.conf < 0.5);
    if (!doubtful.length || !preview) return;
    const cur = s.notes.find((n) => s.selected.includes(n.id));
    const from = cur ? cur.start + 1e-3 : preview.time;
    const n = doubtful.find((x) => x.start > from) ?? doubtful[0];
    s.select([n.id]);
    void preview.play(Math.max(0, n.start - 0.8));
  }

  const buildSong = (audioFile?: string): Song =>
    toSong(st.notes, {
      id: st.editingSongId ?? `studio-${Date.now().toString(36)}`,
      title: st.meta.title,
      artist: st.meta.artist,
      bpm: st.meta.bpm,
      beatOffset: st.meta.beatOffset,
      audioFile,
    });

  const save = async (andPlay: boolean) => {
    if (!st.notes.length) return;
    setSaving("Enregistrement…");
    try {
      const existing = st.editingSongId ? useGame.getState().imported.find((s) => s.id === st.editingSongId) : undefined;
      let audioFile = existing?.audioFile;
      const id = st.editingSongId ?? `studio-${Date.now().toString(36)}`;
      if (!audioFile) audioFile = await storeAudio(`${id}.${st.source!.ext}`, st.source!.bytes);
      const song = { ...buildSong(audioFile), id };
      await game.addSong(song);
      useTrophies.getState().unlock("composer");
      useStudio.setState({ editingSongId: id, dirty: false });
      setSaving("Enregistré dans ta bibliothèque ✓");
      window.setTimeout(() => setSaving(null), 2200);
      if (andPlay) {
        preview?.pause();
        useStudio.getState().close();
        game.setSong(id);
        game.startRun();
      }
    } catch (e) {
      setSaving(`Échec de l'enregistrement : ${(e as Error).message}`);
    }
  };

  const quit = () => {
    if (st.dirty && !window.confirm("Quitter le studio ? Les modifications non enregistrées seront perdues.")) return;
    preview?.pause();
    st.close();
    game.go("menu");
  };

  const baseName = safeFileName(`${st.meta.artist ? st.meta.artist + " - " : ""}${st.meta.title}`, "partition");

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button className="rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20" onClick={quit}>← Quitter</button>
        <input className="w-56 rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-bold outline-none focus:border-fuchsia-400" value={st.meta.title} placeholder="Titre" onChange={(e) => st.setMeta({ title: e.target.value })} />
        <input className="w-44 rounded-lg border border-white/10 bg-black/40 px-3 py-2 outline-none focus:border-fuchsia-400" value={st.meta.artist} placeholder="Artiste" onChange={(e) => st.setMeta({ artist: e.target.value })} />
        <label className="flex items-center gap-1 text-sm text-white/70">
          BPM
          <input type="number" step="0.01" min={30} max={300} className="w-20 rounded-lg border border-white/10 bg-black/40 px-2 py-2 outline-none" value={st.meta.bpm} onChange={(e) => st.setMeta({ bpm: Math.max(30, Math.min(300, Number(e.target.value) || 120)) })} />
        </label>
        <div className="text-sm text-white/60">
          Tonalité <b className="text-white">{st.meta.keyName || "?"}</b>
          {st.meta.tuningCents !== 0 && <span className="ml-2 text-white/45">accordage {st.meta.tuningCents > 0 ? "+" : ""}{st.meta.tuningCents} ¢</span>}
        </div>
        <div className="ml-auto flex items-center gap-2 text-sm text-white/60">
          <span>{st.notes.length} notes</span>
          {lowConf > 0 && (
            <button
              className="rounded bg-orange-500/20 px-2 py-0.5 text-orange-200 hover:bg-orange-500/35"
              onClick={nextDoubtful}
              title="Aller à la prochaine note peu sûre et l'écouter (raccourci : D)"
            >
              {lowConf} à vérifier ▸
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button className="!px-4 !py-2" onClick={togglePlay}>{playing ? "⏸ Pause" : "▶ Lecture"}</Button>
        <select className="rounded-lg border border-white/10 bg-black/50 px-2 py-2 text-sm" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
          <option value={0.5}>Vitesse 50 %</option>
          <option value={0.75}>Vitesse 75 %</option>
          <option value={1}>Vitesse 100 %</option>
        </select>
        <MiniSlider label="Musique" value={musicVol} onChange={setMusicVol} />
        <MiniSlider label="Voix guide" value={guideVol} onChange={setGuideVol} max={0.6} />
        <label className="flex items-center gap-1 text-sm text-white/70">
          <input type="checkbox" checked={st.snap} onChange={(e) => st.setSnap(e.target.checked)} /> Aimanter
        </label>
        <button className="rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20 disabled:opacity-40" disabled={!st.past.length} onClick={st.undo}>↶ Annuler</button>
        <button className="rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20 disabled:opacity-40" disabled={!st.future.length} onClick={st.redo}>↷ Rétablir</button>
        <button className="rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20" onClick={() => setLyricsOpen(true)}>Paroles…</button>
        <button
          className={`rounded-lg px-3 py-2 text-sm font-semibold ${tapMode ? "bg-gold text-black" : "bg-white/10 hover:bg-white/20"}`}
          onClick={() => (tapMode ? setTapMode(false) : startTap())}
          title="Écoute et maintiens Espace pendant chaque syllabe : le studio crée la note et prend la hauteur détectée."
        >
          {tapMode ? "● Mode tap actif" : "Mode tap"}
        </button>
        <button
          className={`rounded-lg px-3 py-2 text-sm font-semibold ${dictating ? "animate-pulse bg-rose-500 text-white" : "bg-white/10 hover:bg-white/20"}`}
          onClick={() => (dictating ? stopDictation() : void startDictation())}
          title="Chante la mélodie par-dessus le morceau : le studio écrit tes notes (elles remplacent celles du passage chanté)."
        >
          {dictating ? "■ Terminer la dictée" : "🎤 Dictée"}
        </button>
      </div>

      {dictating && (
        <div className="rounded-lg bg-rose-500/15 px-4 py-2 text-sm text-rose-100">
          Dictée : chante la mélodie par-dessus le morceau (au casque de préférence), ta voix s'affiche en rose. <b>Espace</b> ou <b>Échap</b> pour terminer.
        </div>
      )}
      {notice && !dictating && (
        <div className="flex items-center justify-between rounded-lg bg-white/10 px-4 py-2 text-sm text-white/80">
          <span>{notice}</span>
          <button className="text-white/50 hover:text-white" onClick={() => setNotice(null)} aria-label="Fermer">×</button>
        </div>
      )}

      {tapMode && (
        <div className="rounded-lg bg-gold/15 px-4 py-2 text-sm text-amber-100">
          Mode tap : maintiens <b>Espace</b> pendant chaque syllabe chantée (la lecture tourne).
          {tapSyl.current.list.length > 0 && (
            <span className="ml-2">
              Prochaines syllabes :{" "}
              <b className="font-mono">
                {tapSyl.current.list
                  .slice(tapSyl.current.index, tapSyl.current.index + 8)
                  .map((s) => s.text)
                  .join(" · ") || "terminé ✓"}
              </b>
            </span>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1">
        <PianoRoll preview={preview} tap={tap} onSeek={(t) => preview?.seek(t)} />
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="glass min-h-[5.5rem] flex-1 rounded-xl p-3 text-sm">
          {one ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-white/60">Note</span>
              <b className="font-mono text-lg">{noteName(one.midi, true)}</b>
              <label className="flex items-center gap-2">
                Paroles
                <input
                  ref={lyricInput}
                  key={one.id}
                  className="w-40 rounded-lg border border-white/15 bg-black/50 px-2 py-1 outline-none focus:border-fuchsia-400"
                  defaultValue={one.lyric}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  }}
                  onBlur={(e) => e.target.value !== one.lyric && st.updateNote(one.id, { lyric: e.target.value })}
                />
              </label>
              <span className="font-mono text-xs text-white/50">
                {one.start.toFixed(2)} s · {(one.end - one.start).toFixed(2)} s · confiance {Math.round(one.conf * 100)} %
              </span>
              <select className="rounded-lg border border-white/10 bg-black/50 px-2 py-1" value={one.type ?? "normal"} onChange={(e) => st.updateNote(one.id, { type: e.target.value as StudioNote["type"] })}>
                <option value="normal">Normale</option>
                <option value="golden">En or (points x2)</option>
                <option value="freestyle">Libre / rap (rythme seulement)</option>
              </select>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={!!one.newLine} onChange={() => st.toggleNewLine()} /> Nouvelle ligne
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 text-xs text-white/55 lg:grid-cols-3">
              <span><b>Clic</b> : sélectionner · <b>Maj+clic</b> : ajouter</span>
              <span><b>Glisser</b> : déplacer (temps et hauteur)</span>
              <span><b>Bords</b> : allonger / raccourcir</span>
              <span><b>Double-clic</b> : nouvelle note</span>
              <span><b>↑ ↓</b> : demi-ton (Maj : octave)</span>
              <span><b>← →</b> : décaler (Maj : un pas de grille)</span>
              <span><b>S</b> : couper · <b>M</b> : fusionner · <b>Suppr</b> : effacer</span>
              <span><b>G</b> : note en or · <b>F</b> : libre · <b>L</b> : nouvelle ligne</span>
              <span><b>Espace</b> : lecture · <b>Tab</b> : note suivante</span>
              <span><b>Entrée</b> : modifier la syllabe · <b>Ctrl+Z</b> : annuler</span>
              <span><b>D</b> : prochaine note douteuse (orange)</span>
              <span><b>Molette</b> : défiler · <b>Ctrl+molette</b> : zoom</span>
              <span><b>Alt+molette</b> : monter / descendre</span>
            </div>
          )}
        </div>
        <div className="flex flex-col items-end gap-2">
          {saving && <div className="text-sm text-emerald-300">{saving}</div>}
          <div className="flex gap-2">
            <Button variant="ghost" className="!px-3 !py-2 text-sm" disabled={!st.notes.length} onClick={() => download(`${baseName}.txt`, songToUltraStar(buildSong(), st.source!.name), "text/plain;charset=utf-8")}>
              Exporter UltraStar
            </Button>
            <Button variant="ghost" className="!px-3 !py-2 text-sm" disabled={!st.notes.length} onClick={() => download(`${baseName}.json`, songToJson(buildSong(st.source!.name)), "application/json")}>
              Exporter JSON
            </Button>
            <Button variant="ghost" className="!px-3 !py-2 text-sm" disabled={!st.notes.length} onClick={() => void save(false)}>
              Enregistrer
            </Button>
            <Button className="!px-4 !py-2" disabled={!st.notes.length} onClick={() => void save(true)}>
              Chanter maintenant ★
            </Button>
          </div>
        </div>
      </div>

      {lyricsOpen && <LyricsDialog onClose={() => setLyricsOpen(false)} />}
    </div>
  );
}

function MiniSlider({ label, value, onChange, max = 1 }: { label: string; value: number; onChange: (v: number) => void; max?: number }) {
  return (
    <label className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-xs text-white/70">
      {label}
      <input type="range" min={0} max={max} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-20 accent-fuchsia-400" />
    </label>
  );
}

/** Coller / modifier les paroles et les réaligner automatiquement sur les notes. */
function LyricsDialog({ onClose }: { onClose: () => void }) {
  const st = useStudio();
  const [text, setText] = useState(st.lyrics);
  const [info, setInfo] = useState<string | null>(null);
  const count = useMemo(() => parseLyrics(text).length, [text]);
  const apply = () => {
    st.setLyrics(text);
    if (!parseLyrics(text).length) return onClose();
    const { notes, stats, syllables, timedLines, shift } = placeLyrics(st.notes, text);
    st.commit(withIds(notes), []);
    setInfo(
      `${syllables} syllabes posées sur ${notes.length} notes` +
        (timedLines ? ` · ${timedLines} lignes calées sur leur horodatage (LRC)` : "") +
        (shift ? ` · recalées de ${formatShift(shift)}` : "") +
        (stats?.unplaced ? ` · ${stats.unplaced} sans note (à placer en mode tap)` : "") +
        (stats?.dropped ? ` · ${stats.dropped} note(s) parasite(s) retirée(s)` : ""),
    );
  };
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60">
      <Panel className="w-[min(46rem,95%)] space-y-3">
        <div className="text-xl font-black">Paroles</div>
        <p className="text-sm text-white/60">Une ligne par phrase chantée. Les syllabes sont calculées puis posées sur les notes (les débuts de ligne se calent sur les respirations). Des paroles synchronisées .lrc (« [00:12.40] texte ») calent chaque ligne sur son horodatage.</p>
        <textarea className="h-72 w-full rounded-xl border border-white/15 bg-black/40 p-3 text-sm outline-none focus:border-fuchsia-400" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex items-center justify-between">
          <span className="text-xs text-white/50">{info ?? `${count} syllabes · ${st.notes.length} notes`}</span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Fermer</Button>
            <Button onClick={apply}>Poser les paroles</Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
