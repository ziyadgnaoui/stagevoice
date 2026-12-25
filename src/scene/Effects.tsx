import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { live } from "../game/live";

/**
 * Garde-fou : un seul pixel NaN/Inf (reflet extrême, normale dégénérée…) suffit à
 * contaminer tout le flou du bloom et à noircir l'écran. On neutralise ces valeurs
 * (test sur les bits de l'exposant, insensible aux optimisations « fast-math »)
 * et on borne les très fortes intensités avant le filtre de luminosité.
 */
const SANITIZE_GLSL = /* glsl */ `
vec4 svSanitize( vec4 c ) {
  bvec4 bad = equal( floatBitsToUint( c ) & uvec4( 0x7f800000u ), uvec4( 0x7f800000u ) );
  if ( any( bad ) ) return vec4( 0.0 );
  return clamp( c, vec4( 0.0 ), vec4( 64.0 ) );
}
`;

function guardBloom(bloom: UnrealBloomPass) {
  const mat = bloom.materialHighPassFilter;
  if (mat.fragmentShader.includes("svSanitize")) return;
  mat.fragmentShader = mat.fragmentShader
    .replace("void main() {", `${SANITIZE_GLSL}\nvoid main() {`)
    .replace("vec4 texel = texture2D( tDiffuse, vUv );", "vec4 texel = svSanitize( texture2D( tDiffuse, vUv ) );");
  mat.needsUpdate = true;
}

/**
 * Post-traitement : halo lumineux (bloom) sur tout ce qui brille (faisceaux, aura, LED, flammes).
 * Son intensité suit la hype du public et les célébrations.
 */
export function Effects() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const { composer, bloom } = useMemo(() => {
    const composer = new EffectComposer(gl);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.3, 1.45);
    guardBloom(bloom);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    return { composer, bloom };
  }, [gl, scene, camera]);

  useEffect(() => {
    composer.setPixelRatio(gl.getPixelRatio());
    composer.setSize(size.width, size.height);
  }, [composer, gl, size]);
  useEffect(() => () => composer.dispose(), [composer]);

  useFrame((_, dt) => {
    const since = (performance.now() - live.celebrateAt) / 1000;
    const flash = since < 1.2 ? (1 - since / 1.2) * 0.6 : 0;
    bloom.strength = 0.22 + live.hype * 0.38 + flash;
    composer.render(dt);
  }, 1);
  return null;
}
