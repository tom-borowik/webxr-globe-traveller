// Floating name tag for XR: a sprite drawn on top of everything (no depth test),
// so the menu or other parts can never hide it. It keeps a constant angular size.

import * as THREE from 'three';

const W = 1024;
const H = 160;

export class NameTag {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private text = '';
  private aspect = 4;
  /** Width of the drawn box as a fraction of the sprite (the canvas is wider than short names). */
  boxFraction = 1;

  constructor(private style: { border: string; text: string; bg: string }) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: this.texture, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.renderOrder = 30;
    this.sprite.center.set(0.5, 0); // anchor at the bottom centre, above the part
    this.sprite.visible = false;
    this.sprite.raycast = () => {};
  }

  /**
   * Show the tag above a world-space point, sized for the viewer at `eye`.
   * @param angular text height as a fraction of distance (~0.045 ≈ 2.6°)
   */
  /** Width : height of the sprite. */
  get aspectRatio(): number {
    return this.aspect;
  }

  /** Height of the tag (world units) when shown at `anchor` for a viewer at `eye`. */
  heightAt(anchor: THREE.Vector3, eye: THREE.Vector3, angular: number): number {
    return Math.max(0.2, eye.distanceTo(anchor)) * angular * 1.6;
  }

  /** Make sure the canvas holds `text` (so boxFraction is current) without showing the tag. */
  prepare(text: string): void {
    if (text !== this.text) this.draw(text);
  }

  show(text: string, anchor: THREE.Vector3, eye: THREE.Vector3, angular = 0.045): void {
    if (text !== this.text) this.draw(text);
    const d = Math.max(0.2, eye.distanceTo(anchor));
    const h = d * angular * 1.6;
    this.sprite.scale.set(h * this.aspect, h, 1);
    this.sprite.position.copy(anchor).add(new THREE.Vector3(0, d * 0.015, 0));
    this.sprite.visible = true;
  }

  hide(): void {
    this.sprite.visible = false;
  }

  get label(): string {
    return this.sprite.visible ? this.text : '';
  }

  private draw(text: string) {
    this.text = text;
    const c = this.ctx;
    c.clearRect(0, 0, W, H);
    c.font = '600 84px system-ui, sans-serif';
    const tw = Math.min(W - 80, c.measureText(text).width);
    const bw = tw + 80;
    this.boxFraction = bw / W;
    const x = (W - bw) / 2;
    c.beginPath();
    c.roundRect(x, 10, bw, H - 20, 36);
    c.fillStyle = this.style.bg;
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = this.style.border;
    c.stroke();
    c.fillStyle = this.style.text;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, W / 2, H / 2 + 4, W - 80);
    this.texture.needsUpdate = true;
    this.aspect = W / H;
  }

  dispose(): void {
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}
