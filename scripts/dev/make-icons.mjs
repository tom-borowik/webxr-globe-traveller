// Make the app icons from the globe texture (public/textures/earth.jpg): an orthographic globe centred on
// Europe with a gold pin on Paris, on the app's navy background.   node scripts/dev/make-icons.mjs
// icon-512 / icon-192: globe fills most of the tile (Meta: 512², opaque, square corners). maskable-512: globe
// inside the 80% safe zone. scripts/quest/banner.png: 16:9 art for the APK's android:banner.
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const tex = `data:image/jpeg;base64,${fs.readFileSync('public/textures/earth.jpg').toString('base64')}`;
const out = [
  { file: 'public/icons/icon-512.png', w: 512, h: 512, r: 0.44 },
  { file: 'public/icons/icon-192.png', w: 192, h: 192, r: 0.44 },
  { file: 'public/icons/maskable-512.png', w: 512, h: 512, r: 0.34 },
  { file: 'scripts/quest/banner.png', w: 1024, h: 576, r: 0.4 },
  { file: 'scripts/quest/icon-source.png', w: 1024, h: 1024, r: 0.44 },
];
fs.mkdirSync('public/icons', { recursive: true });
fs.mkdirSync('scripts/quest', { recursive: true });
const b = await chromium.launch();
const p = await b.newPage();
const pngs = await p.evaluate(
  async ({ tex, out }) => {
    const img = new Image();
    img.src = tex;
    await img.decode();
    const src = document.createElement('canvas');
    src.width = img.width;
    src.height = img.height;
    const sctx = src.getContext('2d');
    sctx.drawImage(img, 0, 0);
    const data = sctx.getImageData(0, 0, img.width, img.height).data;
    const lat0 = (38 * Math.PI) / 180; // view centre
    const lon0 = (8 * Math.PI) / 180;
    const pin = { lat: (48.8566 * Math.PI) / 180, lon: (2.3522 * Math.PI) / 180 };
    return out.map(({ w, h, r }) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      const bg = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
      bg.addColorStop(0, '#13294a');
      bg.addColorStop(1, '#07111f');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      const R = Math.min(w, h) * r;
      const cx = w / 2;
      const cy = h / 2;
      // atmosphere glow
      const glow = g.createRadialGradient(cx, cy, R * 0.95, cx, cy, R * 1.18);
      glow.addColorStop(0, 'rgba(111,184,255,0.55)');
      glow.addColorStop(1, 'rgba(111,184,255,0)');
      g.fillStyle = glow;
      g.beginPath();
      g.arc(cx, cy, R * 1.18, 0, Math.PI * 2);
      g.fill();
      const im = g.getImageData(0, 0, w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const nx = (x + 0.5 - cx) / R;
          const ny = (cy - y - 0.5) / R;
          const rr = nx * nx + ny * ny;
          if (rr > 1) continue;
          const nz = Math.sqrt(1 - rr);
          // inverse orthographic projection
          const lat = Math.asin(nz * Math.sin(lat0) + ny * Math.cos(lat0));
          const lon = lon0 + Math.atan2(nx, nz * Math.cos(lat0) - ny * Math.sin(lat0));
          const u = (((lon / (2 * Math.PI) + 0.5) % 1) + 1) % 1;
          const v = 0.5 - lat / Math.PI;
          const sx = Math.min(img.width - 1, Math.floor(u * img.width));
          const sy = Math.min(img.height - 1, Math.floor(v * img.height));
          const si = (sy * img.width + sx) * 4;
          const shade = 0.55 + 0.45 * Math.max(0, nz * 0.8 + ny * 0.3 - nx * 0.2);
          const di = (y * w + x) * 4;
          im.data[di] = data[si] * shade;
          im.data[di + 1] = data[si + 1] * shade;
          im.data[di + 2] = data[si + 2] * shade;
          im.data[di + 3] = 255;
        }
      }
      g.putImageData(im, 0, 0);
      // pin on Paris
      const cosc = Math.sin(lat0) * Math.sin(pin.lat) + Math.cos(lat0) * Math.cos(pin.lat) * Math.cos(pin.lon - lon0);
      if (cosc > 0) {
        const px = cx + R * Math.cos(pin.lat) * Math.sin(pin.lon - lon0);
        const py = cy - R * (Math.cos(lat0) * Math.sin(pin.lat) - Math.sin(lat0) * Math.cos(pin.lat) * Math.cos(pin.lon - lon0));
        const s = R * 0.16;
        g.fillStyle = '#ffc45c';
        g.strokeStyle = '#3a2a08';
        g.lineWidth = Math.max(1, s * 0.12);
        g.beginPath();
        g.moveTo(px, py);
        g.bezierCurveTo(px - s * 0.2, py - s * 0.5, px - s * 0.62, py - s * 0.75, px - s * 0.62, py - s * 1.15);
        g.arc(px, py - s * 1.15, s * 0.62, Math.PI, 0);
        g.bezierCurveTo(px + s * 0.62, py - s * 0.75, px + s * 0.2, py - s * 0.5, px, py);
        g.fill();
        g.stroke();
        g.fillStyle = '#3a2a08';
        g.beginPath();
        g.arc(px, py - s * 1.15, s * 0.24, 0, Math.PI * 2);
        g.fill();
      }
      return c.toDataURL('image/png').split(',')[1];
    });
  },
  { tex, out },
);
out.forEach(({ file }, i) => {
  fs.writeFileSync(file, Buffer.from(pngs[i], 'base64'));
  console.log('wrote', file);
});
await b.close();
