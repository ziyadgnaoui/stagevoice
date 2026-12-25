/**
 * « Le public chante avec toi » : quand la salle est chaude (refrains, hype élevée),
 * un chœur de foule reprend la mélodie à voix basse.
 *
 * Synthèse : six dents de scie légèrement désaccordées (trois voix aiguës, trois
 * une octave plus bas), un vibrato commun, puis trois filtres de formants de la
 * voyelle « a » : on obtient un « aaah » de stade plutôt qu'un synthé.
 * La note suit la cible, ramenée dans une tessiture que tout le monde peut chanter.
 */
export class CrowdChoir {
  private oscs: OscillatorNode[] = [];
  private nodes: AudioNode[] = [];
  private level: GainNode;
  private lastMidi: number | null = null;
  private lastLevel = -1;

  /** Niveau maximal du chœur (gain de sortie). */
  static readonly MAX = 0.55;

  constructor(
    private ctx: BaseAudioContext,
    dest: AudioNode,
  ) {
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    const sum = ctx.createGain();
    sum.gain.value = 0.16;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3400;
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.1;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = 10; // cents
    vib.connect(vibDepth);
    const detunes = [-14, -4, 7, -10, 3, 12];
    detunes.forEach((d, i) => {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = 220;
      o.detune.value = d + (i >= 3 ? -1200 : 0);
      vibDepth.connect(o.detune);
      const g = ctx.createGain();
      g.gain.value = i >= 3 ? 0.75 : 1;
      o.connect(g).connect(sum);
      o.start();
      this.oscs.push(o);
      this.nodes.push(g);
    });
    vib.start();
    this.oscs.push(vib);
    sum.connect(lp);
    const formants: [number, number, number][] = [
      [760, 5, 3.2],
      [1180, 7, 1.9],
      [2650, 9, 0.8],
    ];
    for (const [f, q, gain] of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = f;
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      lp.connect(bp).connect(g).connect(this.level);
      this.nodes.push(bp, g);
    }
    this.level.connect(dest);
    this.nodes.push(sum, lp, vibDepth, this.level);
  }

  /** Note MIDI ramenée entre La2 et Sol#3 (voix aiguës une octave au-dessus). */
  static fold(midi: number): number {
    let m = midi;
    while (m < 57) m += 12;
    while (m >= 69) m -= 12;
    return m;
  }

  /**
   * @param midi note à chanter (null = silence)
   * @param intensity 0..1 (0 = le public se tait)
   */
  set(midi: number | null, intensity: number): void {
    const now = this.ctx.currentTime;
    const target = midi === null ? 0 : Math.max(0, Math.min(1, intensity));
    if (midi !== null && midi !== this.lastMidi) {
      const f = 440 * Math.pow(2, (CrowdChoir.fold(midi) - 69) / 12);
      for (let i = 0; i < 6; i++) this.oscs[i].frequency.setTargetAtTime(f, now, 0.035);
      this.lastMidi = midi;
    }
    if (Math.abs(target - this.lastLevel) > 0.02 || (target === 0 && this.lastLevel !== 0)) {
      // Montée lente (la foule se joint peu à peu), retombée plus rapide entre les phrases.
      this.level.gain.setTargetAtTime(target * CrowdChoir.MAX, now, target > this.lastLevel ? 0.6 : 0.18);
      this.lastLevel = target;
    }
  }

  dispose(): void {
    for (const o of this.oscs) {
      try {
        o.stop();
      } catch {
        /* déjà arrêté */
      }
      o.disconnect();
    }
    for (const n of this.nodes) n.disconnect();
  }
}

/**
 * Intensité du chœur selon l'état de la partie : il chante sur les refrains
 * quand la hype dépasse 50 %, et sur toute la chanson quand la salle est « en feu ».
 */
export function choirIntensity(hype: number, chorus: boolean): number {
  const onChorus = chorus ? (hype - 0.5) / 0.5 : 0;
  const onFire = ((hype - 0.82) / 0.18) * 0.6;
  return Math.max(0, Math.min(1, Math.max(onChorus, onFire)));
}
