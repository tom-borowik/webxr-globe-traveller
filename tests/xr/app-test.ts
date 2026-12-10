// Dev-only harness: Globe Traveller on an emulated Meta Quest 3 (IWER). Installs the runtime before the
// app boots, then exposes helpers for Playwright (window.xrt).
import { XRDevice, metaQuest3 } from 'iwer';
import * as THREE from 'three';
import type { CanvasPanel } from '../../src/xr/panel';

const device = new XRDevice(metaQuest3);
device.installRuntime({ forceInstall: true });
device.stereoEnabled = false;

/* eslint-disable @typescript-eslint/no-explicit-any */
const gt = () => (window as any).gt;
const ctrl = (h: 'left' | 'right') => device.controllers[h]!;

/** Point a controller's target ray from `from` toward `to` (IWER's controller pose is the target-ray pose). */
function aim(hand: 'left' | 'right', from: number[], to: number[]) {
  const c = ctrl(hand);
  const f = new THREE.Vector3().fromArray(from);
  const dir = new THREE.Vector3().fromArray(to).sub(f).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
  c.position.set(f.x, f.y, f.z);
  c.quaternion.set(q.x, q.y, q.z, q.w);
}

/** World point at the centre of a panel button. */
function buttonPoint(panel: CanvasPanel, id: string): number[] | null {
  const b = panel.buttons.find((x) => x.id === id);
  if (!b || !panel.mesh.visible) return null;
  panel.mesh.updateMatrixWorld();
  const x = ((b.x + b.w / 2) / panel.width - 0.5) * panel.widthMeters;
  const y = (0.5 - (b.y + b.h / 2) / panel.height) * panel.heightMeters;
  return new THREE.Vector3(x, y, 0).applyMatrix4(panel.mesh.matrixWorld).toArray();
}

const hand = (h: 'left' | 'right') => [h === 'left' ? -0.15 : 0.15, 1.35, -0.2];

const api = {
  device,
  gt,
  aim,
  press: (h: 'left' | 'right', button = 'trigger', v = 1) => ctrl(h).updateButtonValue(button, v),
  session: () => gt()?.shell.host.session ?? null,
  presenting: () => !!gt()?.shell.renderer.xr.isPresenting,
  activeId: () => gt()?.shell.active?.id ?? null,
  settled: () => !gt()?.shell.switching,
  /** Aim the right hand at a world point. */
  aimAt: (p: number[]) => aim('right', hand('right'), p),
  /** Aim at a button on the active scene's info card or control panel. */
  aimAtButton: (panel: 'card' | 'controls' | 'street', id: string) => {
    const s = gt().shell.active;
    const pnl: CanvasPanel = panel === 'card' ? s.card.panel : panel === 'controls' ? s.controls : s.panel;
    const p = buttonPoint(pnl, id);
    if (p) aim('right', hand('right'), p);
    return p;
  },
  /** World point on the active city map, from map-local fractions (-0.5..0.5 across, -0.5..0.5 north→south). */
  mapPoint: (fx: number, fz: number) => {
    const s = gt().shell.active;
    s.map.updateMatrixWorld();
    return new THREE.Vector3(fx, -fz, 0).applyMatrix4(s.map.matrixWorld).toArray();
  },
  /** Aim at a pin head (globe destination or city POI) by id. */
  aimAtPin: (id: string) => {
    const s = gt().shell.active;
    const pin = s.pins.find((x: any) => (x.dest ?? x.poi).id === id);
    if (!pin) return null;
    const p = pin.head.getWorldPosition(new THREE.Vector3()).toArray();
    aim('right', hand('right'), p);
    return p;
  },
  /** How far `point` is sideways from the line straight ahead of the emulated head (metres, + = right). */
  sideways: (point: number[]) => {
    const q = device.quaternion;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
    fwd.y = 0;
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    return new THREE.Vector3(point[0] - device.position.x, 0, point[2] - device.position.z).dot(right);
  },
  /** RGBA of a rendered pixel at the viewport centre, read right after the next frame draws. */
  centrePixel: () =>
    new Promise<number[]>((resolve) => {
      const r = gt().shell.renderer as THREE.WebGLRenderer;
      const orig = r.render;
      r.render = function (scene, camera) {
        orig.call(r, scene, camera);
        r.render = orig;
        const gl = r.getContext();
        const px = new Uint8Array(4);
        gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        resolve([...px]);
      };
    }),
};
(window as unknown as { xrt: typeof api }).xrt = api;

await import('../../src/pages/main');
