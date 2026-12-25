import { useGame } from "../game/store";
import { isDesktop } from "../game/persist";
import { Button, Panel, Slider } from "./common";

export function MainMenu() {
  const go = useGame((s) => s.go);
  const openCalibration = useGame((s) => s.openCalibration);
  const settings = useGame((s) => s.settings);
  const update = useGame((s) => s.updateSettings);

  return (
    <div className="flex h-full items-center px-16">
      <div className="pointer-events-auto max-w-md">
        <div className="text-xs font-bold uppercase tracking-[0.5em] text-cyan-300/80">Karaoké 3D</div>
        <h1 className="bg-gradient-to-r from-fuchsia-400 via-pink-300 to-cyan-300 bg-clip-text text-7xl font-black tracking-tighter text-transparent drop-shadow-[0_0_30px_rgba(255,79,216,0.5)]">
          StageVoice
        </h1>
        <p className="mt-3 text-lg text-white/75">
          Chantez juste, gardez le rythme et faites vibrer la salle. Votre voix pilote les lumières, l'aura et le public.
        </p>
        <div className="mt-8 flex flex-col gap-3">
          <Button className="py-4 text-xl" onClick={() => go("artist")}>
            Jouer
          </Button>
          <Button variant="ghost" className="border-fuchsia-400/50 bg-fuchsia-500/10" onClick={() => go("studio")}>
            ✦ Studio : créer une partition depuis un MP3
          </Button>
          <Button variant="ghost" onClick={() => openCalibration("menu")}>
            Calibrer le micro
          </Button>
        </div>

        <Panel className="mt-8 space-y-4">
          <div>
            <div className="mb-2 text-sm text-white/70">Entrée vocale</div>
            <div className="grid grid-cols-2 gap-2">
              {(["mic", "debug"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => update({ inputMode: m })}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                    settings.inputMode === m ? "border-fuchsia-400 bg-fuchsia-500/25" : "border-white/15 bg-white/5 hover:bg-white/10"
                  }`}
                >
                  {m === "mic" ? "🎤 Micro" : "⌨️ Sans micro (debug)"}
                </button>
              ))}
            </div>
            {settings.inputMode === "debug" && (
              <p className="mt-2 text-xs text-white/60">
                Touches A W S E D F T G Y H U J = Do … Si (Q Z S E D F T G Y H U J en AZERTY), ou activez « Chant auto » en jeu (F2).
              </p>
            )}
          </div>
          <Slider label="Volume de la musique" value={settings.musicVolume} min={0} max={1} step={0.05} onChange={(v) => update({ musicVolume: v })} format={(v) => `${Math.round(v * 100)} %`} />
          <Slider label="Voix guide (mélodie)" value={settings.guideVolume} min={0} max={1} step={0.05} onChange={(v) => update({ guideVolume: v })} format={(v) => `${Math.round(v * 100)} %`} />
          <div className="flex items-center justify-between text-sm">
            <span className="text-white/70">Effets lumineux (bloom)</span>
            <div className="flex gap-1">
              {(["high", "low"] as const).map((g) => (
                <button
                  key={g}
                  onClick={() => update({ graphics: g })}
                  className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${settings.graphics === g ? "border-fuchsia-400 bg-fuchsia-500/25" : "border-white/15 bg-white/5 hover:bg-white/10"}`}
                >
                  {g === "high" ? "Activés" : "Économie"}
                </button>
              ))}
            </div>
          </div>
          <Slider label="Compensation de latence (si les notes « ratent » alors que vous chantez juste)" value={settings.latencyMs} min={-100} max={300} step={10} onChange={(v) => update({ latencyMs: v })} format={(v) => `${v > 0 ? "+" : ""}${v} ms`} />
        </Panel>
        <p className="mt-4 text-xs text-white/40">
          {isDesktop() ? "Version bureau : scores et bibliothèque enregistrés localement." : "Version navigateur : scores enregistrés dans ce navigateur."} Conseil : jouez au casque pour que le micro n'entende pas la musique.
        </p>
      </div>
    </div>
  );
}
