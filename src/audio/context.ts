/** AudioContext unique partagé par le micro, le synthé de démo et le lecteur. */
let ctx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!ctx) ctx = new AudioContext({ latencyHint: "interactive" });
  return ctx;
}

/** Les navigateurs exigent un geste utilisateur avant de démarrer l'audio. */
export async function resumeAudio(): Promise<AudioContext> {
  const c = getAudioContext();
  if (c.state !== "running") await c.resume();
  return c;
}
