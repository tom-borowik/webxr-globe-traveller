// Information card about a destination or POI: one data model, drawn as a DOM card on desktop and as a
// canvas panel in XR. Actions (buttons) call onAction with their id.
import { CanvasPanel, wrapText } from '../xr/panel';
import { THEME } from '../theme/theme';
import { icon, type IconName } from './icons';

export interface CardAction {
  id: string;
  label: string;
  icon?: IconName;
  primary?: boolean;
  disabled?: boolean;
}

export interface CardData {
  title: string;
  subtitle: string;
  text: string;
  thumbnail?: string;
  /** 'contain' shows a portrait photo whole (on a dark backdrop) instead of cropping it. */
  thumbnailFit?: 'cover' | 'contain';
  /** Photo credit, e.g. "Benh LIEU SONG · Public domain", linking to the Commons file page. */
  imageCredit?: { label: string; url: string };
  /** Text source, e.g. "Wikipedia · CC BY-SA 4.0". */
  source?: { label: string; url: string };
  actions: CardAction[];
}

const W = 1400;
const H = 860;
const PAD = 56;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class InfoCard {
  readonly panel = new CanvasPanel(W, H, 0.6);
  readonly el = document.createElement('aside');
  data: CardData | null = null;
  onAction: (id: string) => void = () => {};
  private thumb: HTMLImageElement | null = null;

  constructor() {
    this.el.className = 'info-card';
    this.el.hidden = true;
    this.panel.mesh.visible = false;
    this.panel.mesh.name = 'info-card';
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-id]');
      if (b && !b.disabled) this.onAction(b.dataset.id!);
    });
  }

  get visible(): boolean {
    return !!this.data;
  }

  show(data: CardData): void {
    this.data = data;
    this.el.innerHTML = `
      <button class="close" data-id="close" aria-label="Close">${icon('close', 18)}</button>
      ${data.thumbnail ? `<figure class="${data.thumbnailFit === 'contain' ? 'contain' : ''}"><img src="${esc(data.thumbnail)}" alt="" crossorigin="anonymous">${
        data.imageCredit ? `<figcaption>Photo: <a href="${esc(data.imageCredit.url)}" target="_blank" rel="noopener">${esc(data.imageCredit.label)}${icon('external', 12)}</a></figcaption>` : ''
      }</figure>` : ''}
      <p class="subtitle">${esc(data.subtitle)}</p>
      <h2>${esc(data.title)}</h2>
      <p class="text">${esc(data.text)}</p>
      ${data.source ? `<p class="source">Text: <a href="${esc(data.source.url)}" target="_blank" rel="noopener">${esc(data.source.label)}${icon('external', 12)}</a></p>` : ''}
      <div class="actions">${data.actions
        .map((a) => `<button class="btn ${a.primary ? 'primary' : 'ghost'}" data-id="${esc(a.id)}" ${a.disabled ? 'disabled' : ''}>${a.icon ? icon(a.icon) : ''}<span>${esc(a.label)}</span></button>`)
        .join('')}</div>`;
    this.el.hidden = false;
    this.panel.mesh.visible = true;
    this.thumb = null;
    this.drawPanel();
    if (data.thumbnail) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (this.data !== data) return;
        this.thumb = img;
        this.drawPanel();
      };
      img.src = data.thumbnail;
    }
  }

  hide(): void {
    this.data = null;
    this.el.hidden = true;
    this.panel.mesh.visible = false;
  }

  private drawPanel() {
    const d = this.data;
    if (!d) return;
    const bh = 104;
    const by = H - PAD - bh;
    const gap = 24;
    const bw = (W - PAD * 2 - gap * (d.actions.length - 1)) / Math.max(1, d.actions.length);
    const buttons = d.actions.map((a, i) => ({ ...a, x: PAD + i * (bw + gap), y: by, w: bw, h: bh }));
    this.panel.set((c) => {
      const thumbW = this.thumb ? 380 : 0;
      const textW = W - PAD * 2 - (thumbW ? thumbW + 40 : 0);
      if (this.thumb) {
        const x0 = W - PAD - thumbW;
        const t = this.thumb;
        c.save();
        c.beginPath();
        c.roundRect(x0, PAD, thumbW, thumbW, 24);
        c.clip();
        if (d.thumbnailFit === 'contain') {
          // whole picture, centred on a dark backdrop
          c.fillStyle = 'rgba(0,0,0,0.35)';
          c.fillRect(x0, PAD, thumbW, thumbW);
          const s = Math.min(thumbW / t.width, thumbW / t.height);
          c.drawImage(t, x0 + (thumbW - t.width * s) / 2, PAD + (thumbW - t.height * s) / 2, t.width * s, t.height * s);
        } else {
          const s = Math.max(thumbW / t.width, thumbW / t.height);
          const sw = thumbW / s;
          const sh = thumbW / s;
          c.drawImage(t, (t.width - sw) / 2, (t.height - sh) / 2, sw, sh, x0, PAD, thumbW, thumbW);
        }
        c.restore();
        if (d.imageCredit) {
          c.fillStyle = THEME.muted;
          c.font = `400 24px ${THEME.font}`;
          c.textAlign = 'left';
          c.textBaseline = 'alphabetic';
          wrapText(c, `Photo: ${d.imageCredit.label}`, x0, PAD + thumbW + 36, thumbW, 30, 3);
        }
      }
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
      c.fillStyle = THEME.accent;
      c.font = `600 38px ${THEME.font}`;
      c.fillText(d.subtitle.toUpperCase(), PAD, PAD + 34, textW);
      c.fillStyle = THEME.text;
      c.font = `700 76px ${THEME.font}`;
      let y = wrapText(c, d.title, PAD, PAD + 34 + 84, textW, 82, 2);
      c.fillStyle = THEME.text2;
      c.font = `400 36px ${THEME.font}`;
      y = wrapText(c, d.text, PAD, y + 14, textW, 50, Math.max(2, Math.floor((by - 70 - y) / 50)));
      if (d.source) {
        c.fillStyle = THEME.muted;
        c.font = `400 28px ${THEME.font}`;
        c.fillText(`Text: ${d.source.label}`, PAD, by - 26, W - PAD * 2);
      }
    }, buttons);
  }
}
