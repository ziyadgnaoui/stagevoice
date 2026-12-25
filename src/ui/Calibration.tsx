import { useEffect, useState } from "react";
import { resumeAudio } from "../audio/context";
import { CLICK_COUNT, compensationFor, measureLatency } from "../audio/latency";
import { MicInput, type MicDevice } from "../audio/mic";
import { noteName } from "../audio/pitchMath";
import { applyVoiceSettings, mic } from "../game/devices";
import { useTrophies } from "../game/progress";
import { useGame } from "../game/store";
import { Button, Panel, ScreenTitle, Slider, useFrameValue } from "./common";

const DB_MIN = -80;
const DB_MAX = 0;
const pct = (db: number) => ((Math.max(DB_MIN, Math.min(DB_MAX, db)) - DB_MIN) / (DB_MAX - DB_MIN)) * 100;

/**
 * Calibration : choix du périphérique, gain, seuil de bruit (noise gate)
 * avec mesure automatique du bruit ambiant, et test de la détection de hauteur.
 */
export function Calibration() {
  const settings = useGame((s) => s.settings);
  const update = useGame((s) => s.updateSettings);
  const go = useGame((s) => s.go);
  const returnTo = useGame((s) => s.calibrationReturn);
  const startRun = useGame((s) => s.startRun);
  const [devices, setDevices] = useState<MicDevice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [latTest, setLatTest] = useState<{ running: boolean; dots: (boolean | null)[]; msg: string | null; ok: boolean }>({
    running: false,
    dots: [],
    msg: null,
    ok: false,
  });

  const runLatencyTest = async () => {
    const input = mic.output;
    if (!input) return;
    await resumeAudio();
    setLatTest({ running: true, dots: Array(CLICK_COUNT).fill(null), msg: null, ok: false });
    let heard = 0;
    const res = await measureLatency(input, (i, detected) => {
      if (detected) heard++;
      setLatTest((s) => ({ ...s, dots: s.dots.map((d, k) => (k === i ? detected : d)) }));
    });
    if (!res) {
      setLatTest((s) => ({
        ...s,
        running: false,
        ok: false,
        msg:
          heard >= CLICK_COUNT / 2
            ? "Mesures incohérentes (bruit, musique ou voix pendant le test). Refais-le au calme, en ne faisant du bruit que sur les clics."
            : "Clics non captés. Monte le volume, rapproche le micro des haut-parleurs, ou (avec un casque) tape dans tes mains sur chaque clic, puis relance.",
      }));
      return;
    }
    const comp = compensationFor(res.roundTrip);
    update({ latencyMs: comp });
    useTrophies.getState().unlock("on-time");
    const shaky = res.spread > 0.025;
    setLatTest((s) => ({
      ...s,
      running: false,
      ok: true,
      msg: `Retard mesuré : ${Math.round(res.roundTrip * 1000)} ms (${res.count}/${CLICK_COUNT} clics${shaky ? ", mesures dispersées : relance si besoin" : ""}). Compensation réglée à ${comp > 0 ? "+" : ""}${comp} ms.`,
    }));
  };

  const start = async (deviceId?: string) => {
    setError(null);
    try {
      await resumeAudio();
      await mic.start(deviceId || undefined, settings.gain);
      applyVoiceSettings();
      setDevices(await MicInput.listDevices());
    } catch (e) {
      setError(
        (e as Error).name === "NotAllowedError"
          ? "Accès au micro refusé. Autorisez-le dans les réglages du système, ou jouez en mode sans micro."
          : `Micro indisponible : ${(e as Error).message}`,
      );
    }
  };

  useEffect(() => {
    void start(settings.micDeviceId);
  }, []);

  useEffect(() => {
    applyVoiceSettings();
  }, [settings]);

  const sample = useFrameValue(() => (mic.active ? mic.sample() : null));

  const measureNoise = async () => {
    setMeasuring(true);
    const values: number[] = [];
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const loop = () => {
        values.push(mic.sample().db);
        if (performance.now() - t0 < 2000) requestAnimationFrame(loop);
        else resolve();
      };
      loop();
    });
    values.sort((a, b) => a - b);
    const p90 = values[Math.floor(values.length * 0.9)] ?? -60;
    update({ noiseGateDb: Math.round(Math.min(-20, Math.max(-75, p90 + 8))) });
    setMeasuring(false);
  };

  const finish = () => {
    update({ calibrated: true, inputMode: "mic" });
    if (returnTo === "song") startRun();
    else go(returnTo);
  };

  const db = sample?.db ?? -100;
  const open = sample?.aboveGate ?? false;

  return (
    <div className="flex h-full items-center justify-center">
      <Panel className="w-[36rem] space-y-5">
        <ScreenTitle kicker="Réglages" title="Calibration du micro" />
        {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">{error}</p>}

        <label className="block text-sm">
          <div className="mb-1 text-white/70">Périphérique d'entrée</div>
          <select
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2"
            value={settings.micDeviceId}
            onChange={(e) => {
              update({ micDeviceId: e.target.value });
              void start(e.target.value);
            }}
          >
            <option value="">Micro par défaut</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
            ))}
          </select>
        </label>

        <div>
          <div className="mb-1 flex justify-between text-sm text-white/70">
            <span>Niveau d'entrée</span>
            <span className={`font-semibold ${open ? "text-emerald-300" : "text-white/50"}`}>{open ? "Voix détectée" : "Silence (sous le seuil)"}</span>
          </div>
          <div className="relative h-5 overflow-hidden rounded-full bg-white/10">
            <div className={`h-full transition-[width] duration-75 ${open ? "bg-gradient-to-r from-emerald-400 to-lime-300" : "bg-white/30"}`} style={{ width: `${pct(db)}%` }} />
            <div className="absolute top-0 h-full w-0.5 bg-fuchsia-400 shadow-[0_0_8px_#ff4fd8]" style={{ left: `${pct(settings.noiseGateDb)}%` }} title="Seuil de bruit" />
          </div>
          <div className="mt-1 flex justify-between font-mono text-xs text-white/40">
            <span>{DB_MIN} dB</span>
            <span>{db > -100 ? `${db.toFixed(0)} dB` : "—"}</span>
            <span>0 dB</span>
          </div>
        </div>

        <Slider label="Gain du micro" value={settings.gain} min={0.2} max={6} step={0.1} onChange={(v) => update({ gain: v })} format={(v) => `×${v.toFixed(1)}`} />
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <Slider label="Seuil de bruit (noise gate)" value={settings.noiseGateDb} min={-80} max={-15} step={1} onChange={(v) => update({ noiseGateDb: v })} format={(v) => `${v} dB`} />
          </div>
          <Button variant="ghost" className="!py-1.5 text-sm" disabled={!mic.active || measuring} onClick={() => void measureNoise()}>
            {measuring ? "Silence 2 s…" : "Mesurer le bruit"}
          </Button>
        </div>

        <div className="space-y-2 rounded-xl bg-black/30 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">Synchronisation voix / musique</div>
              <div className="text-xs text-white/50">
                Avec des haut-parleurs, laisse le micro entendre les {CLICK_COUNT} clics. Avec un casque, tape dans tes mains (ou dis « ta ») pile sur chaque clic.
              </div>
            </div>
            <Button variant="ghost" className="!py-1.5 shrink-0 text-sm" disabled={!mic.active || latTest.running} onClick={() => void runLatencyTest()}>
              {latTest.running ? "Écoute…" : "Mesurer la latence"}
            </Button>
          </div>
          {latTest.dots.length > 0 && (
            <div className="flex gap-1.5">
              {latTest.dots.map((d, i) => (
                <span key={i} className={`h-2.5 w-2.5 rounded-full ${d === null ? "bg-white/15" : d ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-red-400/70"}`} />
              ))}
            </div>
          )}
          {latTest.msg && <p className={`text-xs ${latTest.ok ? "text-emerald-200" : "text-amber-200"}`}>{latTest.msg}</p>}
          <Slider label="Compensation de latence" value={settings.latencyMs} min={-100} max={400} step={5} onChange={(v) => update({ latencyMs: v })} format={(v) => `${v > 0 ? "+" : ""}${v} ms`} />
        </div>

        <div className="flex items-center gap-4 rounded-xl bg-black/30 px-4 py-3">
          <div className="text-sm text-white/60">Chantez une note tenue :</div>
          <div className="text-3xl font-black text-cyan-300 text-glow">{sample?.midi != null ? noteName(sample.midi, true) : "…"}</div>
          {sample?.midi != null && <div className="font-mono text-sm text-white/50">{(440 * Math.pow(2, (sample.midi - 69) / 12)).toFixed(1)} Hz</div>}
        </div>

        <div className="flex justify-between gap-3">
          <Button
            variant="ghost"
            onClick={() => {
              update({ inputMode: "debug" });
              if (returnTo === "song") startRun();
              else go(returnTo);
            }}
          >
            Jouer sans micro
          </Button>
          <div className="flex gap-3">
            <Button variant="ghost" onClick={() => go(returnTo)}>Retour</Button>
            <Button disabled={!mic.active} onClick={finish}>{returnTo === "song" ? "Valider et chanter" : "Valider"}</Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
