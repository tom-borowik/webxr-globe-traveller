// Phosphor icons (MIT, @phosphor-icons/core, regular weight), one set for both UIs:
// - DOM: icon(name) gives an inline SVG that takes the text colour (currentColor).
// - XR canvas panels: drawIcon() fills the same path data with Path2D, so the Quest browser needs no icon font
//   (emoji and symbol glyphs aren't reliable in its canvas fonts).
// Every regular-weight icon is a single filled <path> in a 256×256 viewBox; only the ones used are bundled.
import airplaneTilt from '@phosphor-icons/core/assets/regular/airplane-tilt.svg?raw';
import arrowCounterClockwise from '@phosphor-icons/core/assets/regular/arrow-counter-clockwise.svg?raw';
import arrowSquareOut from '@phosphor-icons/core/assets/regular/arrow-square-out.svg?raw';
import globeHemisphereWest from '@phosphor-icons/core/assets/regular/globe-hemisphere-west.svg?raw';
import hourglassMedium from '@phosphor-icons/core/assets/regular/hourglass-medium.svg?raw';
import image from '@phosphor-icons/core/assets/regular/image.svg?raw';
import info from '@phosphor-icons/core/assets/regular/info.svg?raw';
import mapTrifold from '@phosphor-icons/core/assets/regular/map-trifold.svg?raw';
import panorama from '@phosphor-icons/core/assets/regular/panorama.svg?raw';
import pause from '@phosphor-icons/core/assets/regular/pause.svg?raw';
import play from '@phosphor-icons/core/assets/regular/play.svg?raw';
import signOut from '@phosphor-icons/core/assets/regular/sign-out.svg?raw';
import speakerHigh from '@phosphor-icons/core/assets/regular/speaker-high.svg?raw';
import speakerSlash from '@phosphor-icons/core/assets/regular/speaker-slash.svg?raw';
import virtualReality from '@phosphor-icons/core/assets/regular/virtual-reality.svg?raw';
import warningCircle from '@phosphor-icons/core/assets/regular/warning-circle.svg?raw';
import x from '@phosphor-icons/core/assets/regular/x.svg?raw';
import caretLeft from '@phosphor-icons/core/assets/regular/caret-left.svg?raw';
import caretRight from '@phosphor-icons/core/assets/regular/caret-right.svg?raw';
import images from '@phosphor-icons/core/assets/regular/images.svg?raw';
import copy from '@phosphor-icons/core/assets/regular/copy.svg?raw';
import eyeSlash from '@phosphor-icons/core/assets/regular/eye-slash.svg?raw';

/** Icons by what they mean in this app (so a scene asks for 'globe', not a Phosphor name). */
const SVGS = {
  close: x,
  globe: globeHemisphereWest,
  map: mapTrifold,
  aerial: image,
  visit: airplaneTilt,
  street: panorama,
  noStreet: eyeSlash,
  soon: hourglassMedium,
  credits: info,
  exit: signOut,
  xr: virtualReality,
  pause,
  play,
  replay: arrowCounterClockwise,
  sound: speakerHigh,
  muted: speakerSlash,
  external: arrowSquareOut,
  warning: warningCircle,
  copy,
  gallery: images,
  prev: caretLeft,
  next: caretRight,
} as const;

export type IconName = keyof typeof SVGS;

const pathData = (svg: string): string[] => [...svg.matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]);
const PATHS = Object.fromEntries(Object.entries(SVGS).map(([k, svg]) => [k, pathData(svg)])) as Record<IconName, string[]>;

/** Inline SVG for DOM buttons and links; decorative (the button carries the label). */
export function icon(name: IconName, size = 20): string {
  const d = PATHS[name].map((p) => `<path d="${p}"/>`).join('');
  return `<svg class="icon" viewBox="0 0 256 256" width="${size}" height="${size}" fill="currentColor" aria-hidden="true" focusable="false">${d}</svg>`;
}

const path2d = new Map<IconName, Path2D[]>();

/** Fill an icon into a canvas, its top-left corner at (x, y). */
export function drawIcon(c: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, color: string): void {
  let paths = path2d.get(name);
  if (!paths) path2d.set(name, (paths = PATHS[name].map((d) => new Path2D(d))));
  c.save();
  c.translate(x, y);
  c.scale(size / 256, size / 256);
  c.fillStyle = color;
  for (const p of paths) c.fill(p);
  c.restore();
}
