import * as THREE from "three";

const GRAIN = "uniform float uVeil; float veilGrain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }";

/**
 * Lets a doll dissolve when the lens comes too close to it. It keeps its shadow, so in first person you still stand on the ground.
 * It works from outside, on whatever meshes the doll is wearing, and knows nothing about how a doll is made.
 */
export class Veil {
  private amount = { value: 0 };
  private seen = new WeakSet<THREE.Material>();
  constructor(private root: THREE.Object3D) {
    this.dress();
  }
  set(k: number) {
    if (k > 0) this.dress();
    this.amount.value = k;
  }
  private dress() {
    this.root.traverse((o) => {
      // The soft smudge under the feet casts nothing, and stays.
      if (!(o instanceof THREE.Mesh) || !o.castShadow || Array.isArray(o.material) || this.seen.has(o.material)) return;
      const m = o.material as THREE.Material;
      this.seen.add(m);
      const [compile, key] = [m.onBeforeCompile.bind(m), m.customProgramCacheKey.bind(m)];
      const name = key();
      m.onBeforeCompile = (shader, gl) => {
        compile(shader, gl);
        shader.uniforms.uVeil = this.amount;
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>\n${GRAIN}`)
          .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (veilGrain(gl_FragCoord.xy) < uVeil * 1.02) discard;");
      };
      m.customProgramCacheKey = () => `veil-${name}`;
      m.needsUpdate = true;
    });
  }
}
