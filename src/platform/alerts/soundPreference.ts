// FR-6.5: sound on or off is a per-device choice (a laptop and a phone often want different
// things), so it lives in localStorage rather than the synced settings.

const KEY = 'timer-sound';

export function isSoundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true; // storage unavailable: keep the default
  }
}

export function setSoundOn(on: boolean): void {
  localStorage.setItem(KEY, on ? 'on' : 'off');
}
