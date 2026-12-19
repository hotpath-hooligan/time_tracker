import { accentPref, type Accent } from '../platform/devicePrefs';

/** FR-15.1: color the app with an accent, the saved one unless given. */
export function applyAccent(accent: Accent = accentPref.get()): void {
  document.documentElement.dataset.accent = accent;
}
