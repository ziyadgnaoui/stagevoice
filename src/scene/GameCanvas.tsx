import { Sparkles } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Component, type ReactNode } from "react";
import * as THREE from "three";
import { useGame } from "../game/store";
import { Artist } from "./Artist";
import { Aura } from "./Aura";
import { CameraRig } from "./CameraRig";
import { Crowd } from "./Crowd";
import { DiscoBall } from "./DiscoBall";
import { Effects } from "./Effects";
import { Lasers } from "./Lasers";
import { Pyro } from "./Pyro";
import { StageProps } from "./StageProps";
import { Stage } from "./Stage";
import { StageLights } from "./StageLights";

/** Si WebGL est indisponible, on garde l'interface jouable sur un fond dégradé. */
class WebGLGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <div className="absolute inset-0 bg-gradient-to-br from-fuchsia-950 via-black to-cyan-950">
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 text-xs text-white/50">
            WebGL indisponible : la scène 3D est désactivée (mettez à jour vos pilotes graphiques).
          </div>
        </div>
      );
    return this.props.children;
  }
}

export function GameCanvas() {
  return (
    <WebGLGuard>
      <Scene3D />
    </WebGLGuard>
  );
}

/** Canvas 3D unique, toujours monté : il sert de décor aux menus comme au jeu. */
function Scene3D() {
  const artistId = useGame((s) => s.artistId);
  const screen = useGame((s) => s.screen);
  const quality = useGame((s) => s.settings.graphics);
  return (
    <Canvas
      id="stage3d"
      className="!absolute inset-0"
      frameloop={screen === "studio" ? "never" : "always"}
      dpr={quality === "high" ? [1, 1.75] : [1, 1.25]}
      camera={{ fov: 55, near: 0.1, far: 120, position: [0, 3, 8] }}
      gl={{ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.1;
        scene.background = new THREE.Color("#05030a");
        scene.fog = new THREE.Fog("#05030a", 14, 40);
      }}
    >
      <ambientLight intensity={0.25} color="#8a7cff" />
      <hemisphereLight args={["#6b5cff", "#120a1a", 0.35]} />
      <directionalLight position={[0, 6, 12]} intensity={0.35} color="#ffd9b0" />
      <Stage artistId={artistId} />
      <StageProps artistId={artistId} />
      <Lasers artistId={artistId} />
      <DiscoBall artistId={artistId} quality={quality} />
      <Pyro artistId={artistId} />
      <StageLights artistId={artistId} />
      <Artist key={artistId} id={artistId} />
      <Aura artistId={artistId} />
      <Crowd />
      <Sparkles count={120} scale={[16, 8, 12]} position={[0, 5, 3]} size={2} speed={0.25} opacity={0.35} color="#ffffff" />
      <CameraRig screen={screen} />
      {quality === "high" && <Effects />}
    </Canvas>
  );
}
