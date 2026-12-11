// Canvas-texture UI panel for XR. Content is drawn into a 2D canvas by a callback; buttons are laid out
// in canvas pixels, and ray hits map back to them through the plane's UVs.

import * as THREE from 'three';
import { THEME } from '../theme/theme';
import { drawIcon, type IconName } from '../ui/icons';

export interface PanelButton {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  /** Drawn before the label (or alone, centred, when the label is empty). */
  icon?: IconName;
  primary?: boolean;
  disabled?: boolean;
}

export interface PanelHit {
  distance: number;
  /** Button under the ray, or null for the panel background. */
  button: string | null;
}

export class CanvasPanel {
  readonly mesh: THREE.Mesh;
  readonly canvas = document.createElement('canvas');
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  buttons: PanelButton[] = [];
  hover: string | null = null;
  private pressed: string | null = null;
  private raycaster = new THREE.Raycaster();
  private drawContent: (ctx: CanvasRenderingContext2D, panel: CanvasPanel) => void = () => {};

  constructor(
    readonly width: number,
    readonly height: number,
    readonly widthMeters: number,
  ) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthMeters, (widthMeters * height) / width), mat);
    this.mesh.renderOrder = 20;
  }

  get heightMeters(): number {
    return (this.widthMeters * this.height) / this.width;
  }

  /** Set what the panel shows and the buttons it has, then redraw. */
  set(draw: (ctx: CanvasRenderingContext2D, panel: CanvasPanel) => void, buttons: PanelButton[]): void {
    this.drawContent = draw;
    this.buttons = buttons;
    this.redraw();
  }

  redraw(): void {
    const c = this.ctx;
    c.clearRect(0, 0, this.width, this.height);
    c.beginPath();
    c.roundRect(4, 4, this.width - 8, this.height - 8, 36);
    c.fillStyle = THEME.panel;
    c.fill();
    c.lineWidth = 4;
    c.strokeStyle = THEME.line;
    c.stroke();
    this.drawContent(c, this);
    for (const b of this.buttons) this.drawButton(b);
    this.texture.needsUpdate = true;
  }

  private drawButton(b: PanelButton) {
    const c = this.ctx;
    const hot = this.hover === b.id && !b.disabled;
    const down = this.pressed === b.id && hot;
    c.beginPath();
    c.roundRect(b.x, b.y + (down ? 3 : 0), b.w, b.h, Math.min(28, b.h / 2));
    c.fillStyle = b.disabled ? 'rgba(255,255,255,0.05)' : b.primary ? (hot ? '#ffd88a' : THEME.accent) : hot ? 'rgba(255,196,92,0.22)' : 'rgba(255,255,255,0.08)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = b.disabled ? 'rgba(255,255,255,0.1)' : hot ? THEME.lineStrong : THEME.line;
    c.stroke();
    const color = b.disabled ? THEME.muted : b.primary ? THEME.accentDark : THEME.text;
    const cy = b.y + b.h / 2 + (down ? 3 : 0);
    c.fillStyle = color;
    c.font = `600 ${Math.round(b.h * 0.42)}px ${THEME.font}`;
    c.textBaseline = 'middle';
    if (!b.icon) {
      c.textAlign = 'center';
      c.fillText(b.label, b.x + b.w / 2, cy, b.w - 20);
      return;
    }
    // icon and label centred together; the label shrinks (fillText maxWidth) when the key is narrow
    const size = Math.round(b.h * (b.label ? 0.42 : 0.5));
    const gap = b.label ? Math.round(size * 0.35) : 0;
    const textW = b.label ? Math.min(c.measureText(b.label).width, b.w - 28 - size - gap) : 0;
    const x0 = b.x + (b.w - (size + gap + textW)) / 2;
    drawIcon(c, b.icon, x0, cy - size / 2, size, color);
    if (b.label) {
      c.textAlign = 'left';
      c.fillText(b.label, x0 + size + gap, cy, textW);
    }
  }

  /** Where a ray hits the panel (null when it misses or the panel is hidden). */
  hit(ray: THREE.Ray): PanelHit | null {
    if (!this.mesh.visible || !isShown(this.mesh)) return null;
    this.raycaster.ray.copy(ray);
    const [h] = this.raycaster.intersectObject(this.mesh, false);
    if (!h?.uv) return null;
    const px = h.uv.x * this.width;
    const py = (1 - h.uv.y) * this.height;
    const b = this.buttons.find((b) => !b.disabled && px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
    return { distance: h.distance, button: b?.id ?? null };
  }

  setHover(id: string | null): void {
    if (id === this.hover) return;
    this.hover = id;
    this.redraw();
  }

  setPressed(id: string | null): void {
    if (id === this.pressed) return;
    this.pressed = id;
    this.redraw();
  }

  dispose(): void {
    this.texture.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
  }
}

function isShown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Draw word-wrapped text; returns the y below the last line. Lines past maxLines end with an ellipsis. */
export function wrapText(c: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lineH: number, maxLines = 99): number {
  const words = text.split(/\s+/).filter(Boolean);
  let line = '';
  let n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (c.measureText(test).width > maxW && line) {
      n++;
      if (n === maxLines) {
        let last = line;
        while (c.measureText(last + '…').width > maxW && last.length) last = last.slice(0, -1);
        c.fillText(last + '…', x, y);
        return y + lineH;
      }
      c.fillText(line, x, y);
      y += lineH;
      line = words[i];
    } else line = test;
  }
  if (line) {
    c.fillText(line, x, y);
    y += lineH;
  }
  return y;
}
