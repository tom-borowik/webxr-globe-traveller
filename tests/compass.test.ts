import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { easeAngle, northYaw, viewYaw } from '../src/xr/compass';
import { dirHeading } from '../src/scenes/street/orientation';

const close = (a: number, b: number) => expect(Math.abs(THREE.MathUtils.euclideanModulo(a - b + 180, 360) - 180)).toBeLessThan(1e-6);
const D = THREE.MathUtils.radToDeg;

/** World heading the rose's N point (local -Z) ends up on, for a spin inside a frame turned by frameYaw. */
function nPointHeading(spin: number, frameYaw: number): number {
  const v = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), spin + frameYaw);
  return dirHeading(v.x, v.z);
}

describe('compass rose', () => {
  it('points N at north in an unturned frame', () => {
    for (const north of [0, 45, 90, 200, 315]) close(nPointHeading(northYaw(north), 0), north);
  });

  it('stays on world north whichever way its frame (camera, panel) is turned', () => {
    for (const frame of [0, 0.7, Math.PI / 2, Math.PI, -2.4]) for (const north of [0, 67, 293]) close(nPointHeading(northYaw(north, frame), frame), north);
  });

  it('relative to the viewer: facing north shows N ahead, turning right 90° puts N on the left', () => {
    const cam = new THREE.Object3D();
    cam.rotation.set(-0.3, 0, 0, 'YXZ'); // facing north (heading 0), looking down a little
    close(D(northYaw(0, viewYaw(cam.quaternion))), 0); // N along the frame's -Z: straight ahead
    cam.rotation.set(-0.3, -Math.PI / 2, 0, 'YXZ'); // yaw -90° = facing east
    // in the camera's frame, N now sits at heading 270 (to the left)
    close(D(-northYaw(0, viewYaw(cam.quaternion))), 270);
  });

  it('eases along the shortest arc, across ±180°', () => {
    const from = THREE.MathUtils.degToRad(-179);
    const to = THREE.MathUtils.degToRad(179);
    const step = easeAngle(from, to, 0.05);
    // went the 2° way through ±180°, not 358° back through 0°
    expect(Math.abs(D(step))).toBeGreaterThan(179);
    let a = from;
    for (let i = 0; i < 60; i++) a = easeAngle(a, to, 1 / 60);
    expect(Math.abs(D(a) - 179)).toBeLessThan(0.01);
  });
});
