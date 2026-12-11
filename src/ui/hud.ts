// Desktop chrome shared by every scene: header (title, Enter XR, Credits), loading indicator,
// toasts and the credits dialog. Hidden while an XR session runs (XR UI is drawn in 3D).
import type { AppShell } from '../app/app';
import { creditsHtml } from './credits';
import type { NarratorState } from '../audio/narrator';
import { pauseLabel } from './audio-buttons';

const svg = (path: string) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="${path}"/></svg>`;
const ICONS = {
  pause: svg('M6 4h4v16H6zM14 4h4v16h-4z'),
  play: svg('M7 4l13 8-13 8z'),
  replay: svg('M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z'),
  sound: svg('M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z'),
  muted: svg('M3 9v6h4l5 5V4L7 9H3zm13.6 3l2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z'),
};

export class Hud {
  private titleEl: HTMLElement;
  private xrBtn: HTMLButtonElement;
  private spinner: HTMLElement;
  private toastEl: HTMLElement;
  private dialog: HTMLDialogElement;
  private toastTimer = 0;
  private pauseBtn: HTMLButtonElement;
  private muteBtn: HTMLButtonElement;

  constructor(root: HTMLElement, shell: AppShell) {
    const header = document.createElement('header');
    header.className = 'hud-header';
    header.innerHTML = `
      <a class="brand" href="#" aria-label="Back to the globe"><span class="brand-dot"></span>Globe Traveller</a>
      <span class="crumb"></span>
      <span class="spacer"></span>
      <span class="spinner" hidden></span>
      <button class="btn ghost" data-act="credits">Credits</button>
      <button class="btn primary" data-act="xr" hidden>Enter VR</button>`;
    root.appendChild(header);
    this.titleEl = header.querySelector('.crumb')!;
    this.xrBtn = header.querySelector('[data-act=xr]')!;
    this.spinner = header.querySelector('.spinner')!;
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast';
    this.toastEl.hidden = true;
    root.appendChild(this.toastEl);
    // Narration controls, bottom right on every scene
    const audio = document.createElement('div');
    audio.className = 'audio-controls';
    audio.innerHTML = `<button class="round" data-act="audio-pause"></button><button class="round" data-act="audio-mute"></button>`;
    root.appendChild(audio);
    this.pauseBtn = audio.querySelector('[data-act=audio-pause]')!;
    this.muteBtn = audio.querySelector('[data-act=audio-mute]')!;
    this.pauseBtn.addEventListener('click', () => shell.narrator.togglePause());
    this.muteBtn.addEventListener('click', () => shell.narrator.toggleMute());
    shell.narrator.on('change', (s) => this.showAudio(s));
    this.showAudio(shell.narrator.state);

    this.dialog = document.createElement('dialog');
    this.dialog.className = 'credits';
    this.dialog.innerHTML = `${creditsHtml()}<form method="dialog"><button class="btn primary">Close</button></form>`;
    root.appendChild(this.dialog);

    header.querySelector<HTMLAnchorElement>('.brand')!.addEventListener('click', (e) => {
      e.preventDefault();
      shell.router?.('');
    });
    header.querySelector('[data-act=credits]')!.addEventListener('click', () => this.dialog.showModal());
    this.xrBtn.addEventListener('click', () => {
      shell.host.enter().catch((err: unknown) => this.toast(`Could not start XR: ${err instanceof Error ? err.message : err}`));
    });
    void shell.host.supported().then((mode) => {
      if (!mode) return;
      this.xrBtn.hidden = false;
      this.xrBtn.textContent = mode === 'immersive-ar' ? 'Enter XR' : 'Enter VR';
    });
  }

  private showAudio(s: NarratorState) {
    const label = pauseLabel(s);
    this.pauseBtn.innerHTML = label === 'Pause' ? ICONS.pause : label === 'Replay' ? ICONS.replay : ICONS.play;
    this.pauseBtn.title = `${label} narration`;
    this.pauseBtn.setAttribute('aria-label', `${label} narration`);
    this.pauseBtn.disabled = !s.clip;
    this.muteBtn.innerHTML = s.muted ? ICONS.muted : ICONS.sound;
    this.muteBtn.title = s.muted ? 'Unmute narration' : 'Mute narration';
    this.muteBtn.setAttribute('aria-label', 'Mute narration');
    this.muteBtn.setAttribute('aria-pressed', String(s.muted));
  }

  setTitle(t: string): void {
    this.titleEl.textContent = t;
  }

  busy(on: boolean): void {
    this.spinner.hidden = !on;
  }

  toast(msg: string, ms = 4000): void {
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toastEl.hidden = true), ms);
  }
}
