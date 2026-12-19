import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accentPref, phoneTrackingPref, soundPref, trackedApps, webNoticeSeenPref } from './devicePrefs';

describe('device preferences', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sound is on by default and remembers the choice (FR-6.5)', () => {
    expect(soundPref.get()).toBe(true);
    soundPref.set(false);
    expect(soundPref.get()).toBe(false);
    expect(store.get('timer-sound')).toBe('off');
    soundPref.set(true);
    expect(soundPref.get()).toBe(true);
  });

  it('accent is indigo by default, remembers the choice, and ignores an unknown color (FR-15.1)', () => {
    expect(accentPref.get()).toBe('indigo');
    accentPref.set('teal');
    expect(accentPref.get()).toBe('teal');
    store.set('accent-color', 'mauve');
    expect(accentPref.get()).toBe('indigo');
  });

  it('falls back to the default when storage is unavailable', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
    });
    expect(soundPref.get()).toBe(true);
    expect(phoneTrackingPref.get().sleep).toBe(false);
  });

  it('phone tracking starts off, fills in missing fields, and survives a corrupt value (FR-14.2)', () => {
    expect(phoneTrackingPref.get()).toEqual({ sleep: false, apps: false, allApps: true, selected: [] });
    store.set('phone-tracking', JSON.stringify({ sleep: true }));
    expect(phoneTrackingPref.get()).toEqual({ sleep: true, apps: false, allApps: true, selected: [] });
    store.set('phone-tracking', '{not json');
    expect(phoneTrackingPref.get().sleep).toBe(false);
  });

  it('trackedApps reads the tracking choice', () => {
    const off = phoneTrackingPref.get();
    expect(trackedApps(off)).toBe('off');
    expect(trackedApps({ ...off, apps: true })).toBeNull();
    expect(trackedApps({ ...off, apps: true, allApps: false, selected: [] })).toBe('off');
    expect(trackedApps({ ...off, apps: true, allApps: false, selected: ['a.b'] })).toEqual(['a.b']);
  });

  it('remembers that the web notice was seen (FR-6.3)', () => {
    expect(webNoticeSeenPref.get()).toBe(false);
    webNoticeSeenPref.set(true);
    expect(store.get('webTimerNoticeSeen')).toBe('1');
    expect(webNoticeSeenPref.get()).toBe(true);
  });
});
