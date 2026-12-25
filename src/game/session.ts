import { resumeAudio } from "../audio/context";
import type { DebugVoice } from "../audio/debugVoice";
import { choirIntensity } from "../audio/choir";
import { SongPlayer } from "../audio/player";
import { TakeRecorder, useTake } from "../audio/take";
import type { Grade } from "../audio/pitchMath";
import type { VoiceSample, VoiceSource } from "../audio/voice";
import { songDuration, type Song } from "../data/types";
import { live, resetLive } from "./live";
import { PerformanceRecorder } from "./performance";
import { COMBO_X2, COMBO_X4, ScoreEngine, type NoteVerdict } from "./scoring";

export interface SessionOptions {
  song: Song;
  voice: VoiceSource;
  debug: DebugVoice | null;
  audio: AudioBuffer | null;
  guideVolume: number;
  musicVolume: number;
  /** Retard (s) entre ce que le joueur entend et ce que le jeu détecte de sa voix. */
  latency: number;
  /** Sortie du micro : si présente, la prestation est enregistrée pour la réécoute. */
  voiceNode?: AudioNode | null;
  onVerdict?: (v: NoteVerdict, golden: boolean) => void;
  onFinish: (engine: ScoreEngine) => void;
}

const LEAD_IN = 3;

/**
 * Une partie : boucle requestAnimationFrame (~60 Hz) qui lit l'horloge audio,
 * échantillonne la voix, nourrit le moteur de score et publie l'état dans `live`.
 */
export class GameSession {
  readonly engine: ScoreEngine;
  readonly recorder = new PerformanceRecorder();
  private player: SongPlayer;
  private raf = 0;
  private lastT = -LEAD_IN;
  private duration: number;
  private chorusRanges: [number, number][] = [];
  private finished = false;
  private lastMultiplier = 1;
  private take: TakeRecorder | null = null;
  private choirIdx = 0;

  constructor(private opts: SessionOptions) {
    this.engine = new ScoreEngine(opts.song);
    this.player = new SongPlayer(opts.musicVolume);
    this.duration = Math.max(songDuration(opts.song), opts.audio?.duration ?? 0);
    const b = opts.song.backing;
    if (b?.chorusBars) {
      const bar = (4 * 60) / opts.song.bpm;
      this.chorusRanges = b.chorusBars.map((s) => [s * bar, (s + 8) * bar]);
    }
  }

  async start(): Promise<void> {
    await resumeAudio();
    resetLive();
    live.duration = this.duration;
    live.bpm = this.opts.song.bpm;
    live.beatOffset = this.opts.song.beatOffset ?? 0;
    live.phase = "countdown";
    this.opts.debug?.attach();
    this.player.start(this.opts.song, { leadIn: LEAD_IN, audio: this.opts.audio, guideVolume: this.opts.guideVolume });
    this.lastT = this.player.time();
    useTake.getState().set(null);
    if (this.opts.voiceNode && TakeRecorder.supported) {
      try {
        this.take = new TakeRecorder(this.player.bus, this.opts.voiceNode, this.opts.latency);
        this.take.start(this.player.time(), this.opts.latency);
      } catch (e) {
        console.warn("Enregistrement de la prise indisponible :", e);
        this.take = null;
      }
    }
    this.raf = requestAnimationFrame(this.frame);
  }

  get paused(): boolean {
    return this.player.paused;
  }

  async pause(): Promise<void> {
    this.take?.pause();
    await this.player.pause();
    live.phase = "paused";
  }

  async resume(): Promise<void> {
    await this.player.resume();
    this.take?.resume();
    live.phase = this.player.time() < 0 ? "countdown" : "playing";
  }

  /** Ajuste la compensation de latence en cours de partie. */
  setLatency(seconds: number): void {
    this.opts.latency = seconds;
  }

  setGuideVolume(v: number): void {
    this.player.setGuideVolume(v);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    if (!this.finished) this.take?.discard();
    this.take = null;
    this.player.dispose();
    this.opts.debug?.detach();
    if (live.phase !== "results") live.phase = "menu";
  }

  private frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.player.paused) return;
    const t = this.player.time();
    const dt = Math.max(0, t - this.lastT);
    this.lastT = t;

    const e = this.engine;
    // Cible pour le mode auto du debug : note active, sinon rien (silence).
    if (this.opts.debug) {
      const n = e.notes.find((x) => x.midi >= 0 && t >= x.start && t < x.start + x.duration);
      this.opts.debug.target = n ? n.midi : null;
    }
    const voice: VoiceSample = this.opts.voice.sample();
    // La voix détectée arrive en retard sur la musique (sortie audio + analyse micro) :
    // on note la voix par rapport à la partition décalée d'autant.
    const ts = t - this.opts.latency;

    live.songTime = t;
    live.latency = this.opts.latency;
    if (t < 0) {
      live.phase = "countdown";
      this.publishVoice(voice, null);
      return;
    }
    live.phase = "playing";

    const verdicts = e.update(ts, dt, voice);
    for (const v of verdicts) this.handleVerdict(v);

    const target = e.activeIdx >= 0 ? e.notes[e.activeIdx] : e.nextSingable(ts);
    this.recorder.push(ts, voice.midi, e.activeIdx >= 0 ? e.notes[e.activeIdx].midi : null);
    this.publishVoice(voice, target ? target.midi : null);
    live.targetFree = target?.type === "freestyle";
    live.cents = e.liveCents;
    live.grade = e.liveGrade as Grade | null;
    live.inRest = e.inRest;
    live.hype = e.hype;
    live.quality = e.quality;
    live.combo = e.combo;
    live.multiplier = e.multiplier;
    live.score = e.score;
    live.sustainPerfect = e.sustainPerfect;
    live.chorus = this.chorusRanges.some(([a, b]) => t >= a && t < b);
    this.player.setCrowdLevel(e.hype);
    this.player.setChoir(this.noteAtMusicTime(t), choirIntensity(e.hype, live.chorus));

    if (!this.finished && ts > this.duration + 1.5) {
      this.finished = true;
      for (const v of e.finish()) this.handleVerdict(v);
      live.phase = "results";
      live.celebrateAt = performance.now();
      cancelAnimationFrame(this.raf);
      void this.take?.finish();
      this.opts.onFinish(e);
    }
  };

  /** Note à chanter à l'instant `t` de la musique (pour le chœur du public, sans latence). */
  private noteAtMusicTime(t: number): number | null {
    const notes = this.engine.notes;
    while (this.choirIdx < notes.length - 1 && notes[this.choirIdx].start + notes[this.choirIdx].duration <= t) this.choirIdx++;
    const n = notes[this.choirIdx];
    return n && n.midi >= 0 && n.type !== "freestyle" && t >= n.start && t < n.start + n.duration ? n.midi : null;
  }

  private publishVoice(voice: VoiceSample, target: number | null) {
    live.sungMidi = voice.midi;
    live.targetMidi = target;
    // -60 dB -> 0, -10 dB -> 1
    live.volume = voice.aboveGate ? Math.max(0, Math.min(1, (voice.db + 60) / 50)) : 0;
  }

  private handleVerdict(v: NoteVerdict) {
    const golden = this.engine.notes[v.noteIdx].type === "golden";
    const m = this.engine.multiplier;
    if (m > this.lastMultiplier && (this.engine.combo === COMBO_X2 || this.engine.combo === COMBO_X4)) {
      live.celebrateAt = performance.now();
    }
    this.lastMultiplier = m;
    this.opts.onVerdict?.(v, golden);
  }
}
