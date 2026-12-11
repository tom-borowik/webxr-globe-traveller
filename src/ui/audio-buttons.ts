// The narration keys on each scene's XR panel (Pause/Play and Mute/Unmute), and what pressing them does.
// Text labels, not symbols: emoji glyphs aren't reliable in the Quest browser's canvas fonts.
import type { Narrator, NarratorState } from '../audio/narrator';
import type { PanelButton } from '../xr/panel';

export const AUDIO_PAUSE = 'audio-pause';
export const AUDIO_MUTE = 'audio-mute';

export function pauseLabel(s: NarratorState): string {
  return s.ended ? 'Replay' : s.paused || s.pending ? 'Play' : 'Pause';
}

/** Two keys side by side starting at x. */
export function audioButtons(s: NarratorState, x: number, y: number, w: number, h: number, gap = 24): PanelButton[] {
  return [
    { id: AUDIO_PAUSE, label: pauseLabel(s), x, y, w, h, disabled: !s.clip },
    { id: AUDIO_MUTE, label: s.muted ? 'Unmute' : 'Mute', x: x + w + gap, y, w, h },
  ];
}

/** Handle a narration key; false when `id` isn't one. */
export function pressAudioButton(id: string, narrator: Narrator): boolean {
  if (id === AUDIO_PAUSE) narrator.togglePause();
  else if (id === AUDIO_MUTE) narrator.toggleMute();
  else return false;
  return true;
}
