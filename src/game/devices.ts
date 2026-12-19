import { DebugVoice } from "../audio/debugVoice";
import { MicInput } from "../audio/mic";
import { SILENT_SAMPLE, type VoiceSource } from "../audio/voice";
import { useGame } from "./store";

/** Instances uniques des sources de voix. */
export const mic = new MicInput();
export const debugVoice = new DebugVoice();

/**
 * Source de voix du jeu : clavier/simulation en mode debug (ou dès qu'une touche
 * de note est tenue, même en mode micro), sinon le micro.
 */
export const gameVoice: VoiceSource = {
  sample() {
    const mode = useGame.getState().settings.inputMode;
    if (mode === "debug" || debugVoice.keyHeld) return debugVoice.sample();
    return mic.active ? mic.sample() : SILENT_SAMPLE;
  },
};

/** Applique les réglages courants au micro et à la voix simulée. */
export function applyVoiceSettings(): void {
  const s = useGame.getState().settings;
  mic.noiseGateDb = s.noiseGateDb;
  mic.setGain(s.gain);
  debugVoice.auto = s.autoSing;
  debugVoice.autoErrorCents = s.autoErrorCents;
  debugVoice.detuneCents = s.detuneCents;
}

export async function ensureMic(): Promise<void> {
  const s = useGame.getState().settings;
  if (!mic.active) await mic.start(s.micDeviceId || undefined, s.gain);
  applyVoiceSettings();
}
