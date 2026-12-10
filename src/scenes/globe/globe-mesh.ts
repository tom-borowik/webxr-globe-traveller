// The Earth: Blue Marble texture, Natural Earth borders and a soft atmosphere rim.
import * as THREE from 'three';
import { latLonToXYZ } from '../../geo/coords';

/** The Earth group, and a promise that settles once its texture has loaded (or failed). */
export function createEarth(radius: number, base: string): { group: THREE.Group; ready: Promise<void> } {
  const g = new THREE.Group();
  g.name = 'earth';
  let settle: () => void = () => {};
  const ready = new Promise<void>((r) => (settle = r));
  const tex = new THREE.TextureLoader().load(`${base}textures/earth.jpg`, () => settle(), undefined, () => settle());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 128, 64),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 }),
  );
  sphere.name = 'earth-surface';
  g.add(sphere);

  // Atmosphere: back-facing shell, brighter towards the rim (fresnel), additive.
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.06, 64, 32),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: { color: { value: new THREE.Color(0x6fb8ff) } },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color; varying vec3 vN; varying vec3 vV;
        void main() {
          float f = pow(clamp(1.0 + dot(vN, vV), 0.0, 1.0), 3.0);
          gl_FragColor = vec4(color * f * 1.4, f);
        }`,
    }),
  );
  atmo.raycast = () => {};
  g.add(atmo);

  // Borders load asynchronously; the globe works without them.
  fetch(`${base}data/borders.json`)
    .then((r) => (r.ok ? r.json() : []))
    .then((lines: [number, number][][]) => {
      const pts: number[] = [];
      for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
          pts.push(...latLonToXYZ(line[i - 1][1], line[i - 1][0], radius * 1.002), ...latLonToXYZ(line[i][1], line[i][0], radius * 1.002));
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const seg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
      seg.raycast = () => {};
      g.add(seg);
    })
    .catch(() => {});
  return { group: g, ready };
}

/** A field of stars on a large sphere, for desktop and VR (hidden in AR passthrough). */
export function createStars(count = 1500, radius = 60): THREE.Points {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const t = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    pos.set([radius * s * Math.cos(t), radius * u, radius * s * Math.sin(t)], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0.7 }));
  pts.raycast = () => {};
  return pts;
}
