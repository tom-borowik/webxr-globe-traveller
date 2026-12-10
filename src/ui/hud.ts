// Desktop chrome shared by every scene: header (title, Enter XR, Credits), loading indicator,
// toasts and the credits dialog. Hidden while an XR session runs (XR UI is drawn in 3D).
import type { AppShell } from '../app/app';
import { creditsHtml } from './credits';

export class Hud {
  private titleEl: HTMLElement;
  private xrBtn: HTMLButtonElement;
  private spinner: HTMLElement;
  private toastEl: HTMLElement;
  private dialog: HTMLDialogElement;
  private toastTimer = 0;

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
