import type { Backing, Song } from "../data/types";
import { midiToFreq } from "./pitchMath";

/**
 * Synthétiseur de démo : joue l'accompagnement (pad, basse, batterie) et une
 * voix guide à partir des données de la chanson, sans aucun fichier audio.
 * Les événements sont planifiés au fil de l'eau (fenêtre d'anticipation de 250 ms)
 * pour ne pas créer des milliers de nœuds audio d'un coup.
 */

type SynthEvent = { time: number; play: (t: number) => void };

export class DemoSynth {
  private events: SynthEvent[] = [];
  private cursor = 0;
  private noise: AudioBuffer;
  private bus: GainNode;
  private guideBus: GainNode;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    guideVolume: number,
  ) {
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.9;
    this.bus.connect(out);
    this.guideBus = ctx.createGain();
    this.guideBus.gain.value = guideVolume;
    this.guideBus.connect(out);
    this.noise = makeNoise(ctx);
  }

  setGuideVolume(v: number): void {
    this.guideBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  /** Prépare tous les événements ; t0 = temps AudioContext correspondant à t=0 de la chanson. */
  prepare(song: Song, t0: number): void {
    const ev: SynthEvent[] = [];
    const beat = 60 / song.bpm;
    const backing: Backing | undefined = song.backing;
    if (backing) {
      backing.chords.forEach((chord, bar) => {
        const barT = t0 + bar * 4 * beat;
        const last = bar === backing.chords.length - 1;
        ev.push({ time: barT, play: (t) => this.pad(chord.slice(1), t, (last ? 6 : 4) * beat, backing.style) });
        this.pushBass(ev, chord[0], barT, beat, backing.style, last);
        if (!last) this.pushDrums(ev, barT, beat, backing.style, bar);
        else ev.push({ time: barT, play: (t) => { this.kick(t); this.crash(t); } });
      });
    }
    for (const n of song.notes) {
      if (n.midi < 0 || n.type === "rest") continue;
      ev.push({ time: t0 + n.start, play: (t) => this.guide(n.midi, t, n.duration) });
    }
    ev.sort((a, b) => a.time - b.time);
    this.events = ev;
    this.cursor = 0;
  }

  /** À appeler régulièrement : planifie ce qui tombe dans la fenêtre d'anticipation. */
  tick(lookahead = 0.25): void {
    const horizon = this.ctx.currentTime + lookahead;
    while (this.cursor < this.events.length && this.events[this.cursor].time < horizon) {
      const e = this.events[this.cursor++];
      if (e.time >= this.ctx.currentTime - 0.05) e.play(Math.max(e.time, this.ctx.currentTime));
    }
  }

  dispose(): void {
    this.events = [];
    this.bus.disconnect();
    this.guideBus.disconnect();
  }

  // --- Instruments -----------------------------------------------------------

  private pushBass(ev: SynthEvent[], root: number, barT: number, beat: number, style: Backing["style"], last: boolean) {
    if (last) {
      ev.push({ time: barT, play: (t) => this.bass(root, t, beat * 4, style) });
      return;
    }
    if (style === "electro") {
      for (let i = 0; i < 8; i++) {
        const t = barT + i * beat * 0.5;
        if (i % 2 === 1) ev.push({ time: t, play: (tt) => this.bass(root + (i === 7 ? 12 : 0), tt, beat * 0.45, style) });
      }
    } else if (style === "folk") {
      [0, 1, 2, 3].forEach((i) => {
        const note = i % 2 === 0 ? root : root + 7;
        ev.push({ time: barT + i * beat, play: (t) => this.bass(note, t, beat * 0.9, style) });
      });
    } else {
      [0, 1.5, 2, 3.5].forEach((b, i) => {
        ev.push({ time: barT + b * beat, play: (t) => this.bass(root, t, beat * (i % 2 === 0 ? 1.4 : 0.45), style) });
      });
    }
  }

  private pushDrums(ev: SynthEvent[], barT: number, beat: number, style: Backing["style"], bar: number) {
    const intro = bar < 1;
    for (let i = 0; i < 8; i++) {
      const t = barT + i * beat * 0.5;
      const onBeat = i % 2 === 0;
      const beatIdx = Math.floor(i / 2);
      if (style === "electro") {
        if (onBeat) ev.push({ time: t, play: (tt) => this.kick(tt) });
        if (!onBeat) ev.push({ time: t, play: (tt) => this.hat(tt, 0.12, true) });
        if (onBeat && (beatIdx === 1 || beatIdx === 3) && !intro) ev.push({ time: t, play: (tt) => this.snare(tt, true) });
      } else {
        if (onBeat && (beatIdx === 0 || beatIdx === 2)) ev.push({ time: t, play: (tt) => this.kick(tt) });
        if (onBeat && (beatIdx === 1 || beatIdx === 3) && !intro) ev.push({ time: t, play: (tt) => this.snare(tt, false) });
        ev.push({ time: t, play: (tt) => this.hat(tt, style === "folk" ? 0.05 : 0.07, false) });
      }
    }
  }

  private env(t: number, dur: number, peak: number, attack = 0.01, release = 0.08): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, Math.max(t + attack, t + dur - release));
    g.gain.linearRampToValueAtTime(0, t + dur);
    return g;
  }

  private pad(notes: number[], t: number, dur: number, style: Backing["style"]) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = style === "electro" ? 1800 : 1200;
    const g = this.env(t, dur, style === "folk" ? 0.05 : 0.06, 0.15, 0.3);
    filter.connect(g).connect(this.bus);
    for (const n of notes) {
      for (const detune of [-7, 7]) {
        const o = this.ctx.createOscillator();
        o.type = style === "folk" ? "triangle" : "sawtooth";
        o.frequency.value = midiToFreq(n);
        o.detune.value = detune;
        o.connect(filter);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
    }
  }

  private bass(midi: number, t: number, dur: number, style: Backing["style"]) {
    const o = this.ctx.createOscillator();
    o.type = style === "electro" ? "sawtooth" : "triangle";
    o.frequency.value = midiToFreq(midi);
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(style === "electro" ? 900 : 600, t);
    f.frequency.exponentialRampToValueAtTime(200, t + dur);
    const g = this.env(t, dur, style === "electro" ? 0.22 : 0.3, 0.005, 0.05);
    o.connect(f).connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private kick(t: number) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.7, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + 0.32);
  }

  private noiseHit(t: number, dur: number, gain: number, type: BiquadFilterType, freq: number) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.bus);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.01);
  }

  private snare(t: number, clap: boolean) {
    this.noiseHit(t, clap ? 0.18 : 0.15, clap ? 0.35 : 0.3, "bandpass", clap ? 1500 : 2200);
    if (!clap) {
      const o = this.ctx.createOscillator();
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(120, t + 0.08);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(g).connect(this.bus);
      o.start(t);
      o.stop(t + 0.12);
    }
  }

  private hat(t: number, gain: number, open: boolean) {
    this.noiseHit(t, open ? 0.14 : 0.04, gain, "highpass", 7000);
  }

  private crash(t: number) {
    this.noiseHit(t, 1.6, 0.15, "highpass", 5000);
  }

  /** Voix guide : triangle + léger vibrato, pour aider à trouver la note. */
  private guide(midi: number, t: number, dur: number) {
    const o = this.ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = midiToFreq(midi);
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 6; // cents
    lfo.connect(lfoGain).connect(o.detune);
    const g = this.env(t, Math.max(0.08, dur * 0.95), 0.25, 0.02, Math.min(0.08, dur * 0.3));
    o.connect(g).connect(this.guideBus);
    o.start(t);
    lfo.start(t);
    o.stop(t + dur);
    lfo.stop(t + dur);
  }
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
