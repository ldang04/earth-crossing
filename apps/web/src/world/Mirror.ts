import * as THREE from "three";
import { uniforms } from "./materials.ts";

const UP = new THREE.Vector3(0, 1, 0);

/** Still water's view of the world: the scene drawn once more from as far below the surface as the lens is above it. Costs nothing where no such water is in sight. */
export class Mirror {
  private target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 });
  private camera = new THREE.PerspectiveCamera();
  private busy = false;

  look(gl: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera, level: number, water: THREE.Object3D) {
    if (this.busy) return;
    const at = new THREE.Vector3().setFromMatrixPosition(eye.matrixWorld);
    uniforms.uMirrorOn.value = at.y > level ? 1 : 0;
    if (at.y <= level) return;
    const flip = (v: THREE.Vector3) => v.setY(2 * level - v.y);
    const ahead = new THREE.Vector3(0, 0, -1).applyMatrix4(new THREE.Matrix4().extractRotation(eye.matrixWorld)).add(at);
    const c = this.camera;
    c.position.copy(flip(at.clone()));
    c.up.set(0, 1, 0).applyMatrix4(new THREE.Matrix4().extractRotation(eye.matrixWorld)).reflect(UP);
    c.lookAt(flip(ahead));
    c.near = eye.near;
    c.far = eye.far;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(eye.projectionMatrix);
    uniforms.uMirrorAt.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);

    // The near plane is tilted to lie on the water, so nothing beneath the surface gets into the picture.
    const plane = new THREE.Plane(UP.clone(), -level).applyMatrix4(c.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = c.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1;
    e[14] = clip.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();

    const before = gl.getRenderTarget();
    const full = before ? new THREE.Vector2(before.width, before.height) : gl.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(Math.max(4, Math.round(full.x / 2)), Math.max(4, Math.round(full.y / 2)));
    const [hole, shadows] = [uniforms.uHole.value, gl.shadowMap.autoUpdate];
    this.busy = true;
    uniforms.uHole.value = 0;
    uniforms.uMirror.value = null;
    gl.shadowMap.autoUpdate = false;
    water.visible = false;
    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(scene, c);
    water.visible = true;
    gl.shadowMap.autoUpdate = shadows;
    uniforms.uHole.value = hole;
    uniforms.uMirror.value = this.target.texture;
    gl.setRenderTarget(before);
    this.busy = false;
  }

  dispose() {
    this.target.dispose();
  }
}
