// Palette for canvas/WebGL-drawn UI (XR panels, name tags). Mirrors the CSS variables in src/app/app.css.
export const THEME = {
  bg: '#07111f',
  bg2: '#0d1c31',
  panel: 'rgba(9,20,36,0.94)',
  line: 'rgba(255,196,92,0.28)',
  lineStrong: 'rgba(255,196,92,0.75)',
  accent: '#ffc45c',
  accentDark: '#3a2a08',
  teal: '#4fd1c5',
  text: '#f4f1ea',
  text2: '#d5dbe5',
  muted: '#93a3b8',
  danger: '#ff7a7a',
  font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
} as const;

/** Pin colours by POI category. */
export const CATEGORY_COLOURS: Record<string, string> = {
  Landmark: '#ffc45c',
  Monument: '#ff9f6b',
  Avenue: '#7fd6ff',
  Square: '#9be38f',
  Museum: '#c9a2ff',
  Cathedral: '#ff8fb8',
  Basilica: '#ffe08a',
  Castle: '#ff9f6b',
  Street: '#7fd6ff',
  Palace: '#c9a2ff',
  Viewpoint: '#9be38f',
};
