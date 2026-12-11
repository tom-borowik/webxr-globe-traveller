// Keep name tags from covering each other. Tags are measured as the viewer sees them (angles from the eye,
// in the view's own up/right axes), nearest first; a tag that would overlap one already placed is lifted
// (along the view's up direction) until it clears. Works from any side, e.g. after moving the city map.

import * as THREE from 'three';
import type { NameTag } from './name-tag';

export interface TagItem {
  tag: NameTag;
  text: string;
  anchor: THREE.Vector3;
  angular: number;
  /** Drawn above the others when it overlaps them (hovered/selected). */
  priority?: boolean;
}

const tmp = new THREE.Vector3();
const inv = new THREE.Matrix4();

/**
 * Show tags without overlaps.
 * @param eye viewer position; @param orientation viewer orientation (camera or XR head)
 */
export function showDecluttered(items: TagItem[], eye: THREE.Vector3, orientation: THREE.Quaternion): void {
  inv.compose(eye, orientation, new THREE.Vector3(1, 1, 1)).invert();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(orientation);
  const placed: { l: number; r: number; b: number; t: number }[] = [];
  const order = items
    .map((it) => {
      it.tag.prepare(it.text);
      const v = tmp.copy(it.anchor).applyMatrix4(inv);
      return { it, depth: -v.z, x: v.x, y: v.y };
    })
    .sort((a, b) => Number(!!b.it.priority) - Number(!!a.it.priority) || a.depth - b.depth);
  for (const o of order) {
    const { it } = o;
    if (o.depth <= 0.05) {
      it.tag.hide();
      continue;
    }
    // angular box (tangent space): bottom-centred at the anchor, as NameTag draws it
    const h = it.tag.heightAt(it.anchor, eye, it.angular) / o.depth;
    const halfW = (h * it.tag.aspectRatio * it.tag.boxFraction) / 2;
    const cx = o.x / o.depth;
    let b = o.y / o.depth;
    for (let guard = 0; guard < 8; guard++) {
      const hit = placed.find((p) => cx - halfW < p.r && cx + halfW > p.l && b < p.t && b + h > p.b);
      if (!hit) break;
      b = hit.t + h * 0.08;
    }
    placed.push({ l: cx - halfW, r: cx + halfW, b, t: b + h });
    const lift = (b - o.y / o.depth) * o.depth;
    it.tag.show(it.text, tmp.copy(it.anchor).addScaledVector(up, lift), eye, it.angular);
  }
}
