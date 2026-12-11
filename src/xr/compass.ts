// 3D compass rose: a faceted eight-point star on a disc, with N/E/S/W, that turns to keep its N point
// on north. Used flat on the city map's base, in a desktop screen corner (child of the camera), and
// beside the XR street-view panel. Headings follow src/scenes/street/orientation.ts: degrees clockwise
// from north, direction (sin h, 0, -cos h); a yaw of +θ about +Y lowers every heading by θ.

import * as THREE from 'three';
import { THEME } from '../theme/theme';

const DISC_R = 1.55;
const LONG = 1.0;
const SHORT = 0.62;
const WAIST = 0.17;
const APEX = 0.1;
/** Easing time constant of the spin, seconds. */
const TAU = 0.12;

const deg = THREE.MathUtils.radToDeg;
const rad = THREE.MathUtils.degToRad;
const wrapPi = (a: number) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
const dir = (h: number, r: number, y = 0) => new THREE.Vector3(Math.sin(rad(h)) * r, y, -Math.cos(rad(h)) * r);

/**
 * Spin (yaw about the rose's own up axis, radians) that puts its N point on world heading `northDeg`,
 * when the rose's parent frame is itself turned by `frameYaw` radians about +Y.
 */
export function northYaw(northDeg: number, frameYaw = 0): number {
  return wrapPi(-rad(northDeg) - frameYaw);
}

/** One step of easing `cur` toward `target` along the shortest arc (radians). */
export function easeAngle(cur: number, target: number, dt: number, tau = TAU): number {
  return wrapPi(cur + wrapPi(target - cur) * (1 - Math.exp(-Math.max(0, dt) / tau)));
}

/** Yaw (radians about +Y) of a camera or head orientation, for setNorth's frameYaw; robust when looking down. */
export function viewYaw(q: THREE.Quaternion): number {
  return tmpE.setFromQuaternion(q, 'YXZ').y;
}
const tmpE = new THREE.Euler();

export class CompassRose {
  /** Position and tilt this; the spin happens inside it. */
  readonly group = new THREE.Group();
  private spinner = new THREE.Group();
  private spin = 0;
  private target = 0;

  /** @param overlay draw on top of everything (screen-corner and XR-panel roses) */
  constructor(overlay = false) {
    this.group.add(this.spinner);
    this.group.name = 'compass';
    let order = overlay ? 40 : 1; // draw disc, rim, star, letters in that order (all are transparent)
    const mat = (color: THREE.ColorRepresentation, opacity = 1) =>
      new THREE.MeshBasicMaterial({ color, transparent: overlay || opacity < 1, opacity, side: THREE.DoubleSide, toneMapped: false, depthTest: !overlay, depthWrite: !overlay });
    const add = (m: THREE.Mesh) => {
      m.renderOrder = order++;
      m.raycast = () => {};
      this.spinner.add(m);
    };

    const disc = new THREE.Mesh(new THREE.CircleGeometry(DISC_R, 48), mat(THEME.bg2, 0.88));
    disc.rotation.x = -Math.PI / 2;
    add(disc);
    const rim = new THREE.Mesh(new THREE.RingGeometry(1.08, 1.13, 64), mat(THEME.accent, 0.9));
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.002;
    add(rim);

    // each point is two facets meeting on a ridge from the raised centre to the tip: light and shade
    const point = (h: number, len: number, light: string, dark: string) => {
      const tip = dir(h, len);
      const apex = new THREE.Vector3(0, APEX, 0);
      for (const [side, colour] of [[-45, light], [45, dark]] as const) {
        const g = new THREE.BufferGeometry().setFromPoints([apex, tip, dir(h + side, WAIST, 0.004)]);
        add(new THREE.Mesh(g, mat(colour)));
      }
    };
    for (const h of [45, 135, 225, 315]) point(h, SHORT, '#7e8da3', '#56637a');
    for (const h of [90, 180, 270]) point(h, LONG, THEME.text, '#aab4c3');
    point(0, LONG, '#ff8f8f', '#d24a4a');

    for (const [h, letter] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']] as const) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), this.letterMaterial(letter, letter === 'N' ? '#ff8f8f' : THEME.text, overlay));
      m.position.copy(dir(h, 1.33, 0.003));
      // lie flat, the letter's top pointing outward
      m.rotation.set(-Math.PI / 2, -rad(h), 0, 'YXZ');
      add(m);
    }
  }

  private letterMaterial(letter: string, colour: string, overlay: boolean) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = colour;
    x.font = `800 104px ${THEME.font}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(letter, 64, 70);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, toneMapped: false, depthTest: !overlay, depthWrite: false });
  }

  /** Aim N at world heading `northDeg`, given the yaw of the frame the rose sits in (see northYaw). */
  setNorth(northDeg: number, frameYaw = 0): void {
    this.target = northYaw(northDeg, frameYaw);
  }

  /** Turn by `offsetDeg` at once, so the next updates visibly spin it back onto north. */
  kick(offsetDeg: number): void {
    this.spin = wrapPi(this.spin + rad(offsetDeg));
    this.spinner.rotation.y = this.spin;
  }

  update(dt: number): void {
    this.spin = easeAngle(this.spin, this.target, dt);
    this.spinner.rotation.y = this.spin;
  }

  /** Current heading of the N point in the parent frame (degrees), for tests. */
  get northInFrame(): number {
    return THREE.MathUtils.euclideanModulo(-deg(this.spin), 360);
  }

  set visible(v: boolean) {
    this.group.visible = v;
  }
}

/**
 * Pin a rose (child of `camera`) to a screen corner at a fixed pixel size, tilted like a plate seen
 * from above. `left`/`bottom` are the centre's distance from the canvas's bottom-left corner, px.
 */
export function placeHud(rose: CompassRose, camera: THREE.PerspectiveCamera, canvas: HTMLCanvasElement, left: number, bottom: number, radiusPx = 58): void {
  const H = Math.max(1, canvas.clientHeight);
  const W = Math.max(1, canvas.clientWidth);
  const d = 0.5; // in front of the camera
  const unit = (2 * d * Math.tan(rad(camera.fov) / 2)) / H; // world units per pixel at depth d
  rose.group.position.set((left - W / 2) * unit, (bottom - H / 2) * unit, -d);
  // a wide-angle view magnifies things off-centre (~1/cos of the angle): shrink to keep the pixel size
  rose.group.scale.setScalar((radiusPx / DISC_R) * unit * (d / rose.group.position.length()));
  // face the eye along the line of sight (else the wide-angle corner skews it), then tip the far edge up
  hudQ.setFromUnitVectors(Z, tmpV.copy(rose.group.position).negate().normalize());
  rose.group.quaternion.copy(hudQ).multiply(TILT);
}
const Z = new THREE.Vector3(0, 0, 1);
const TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.1, 0, 0));
const hudQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
