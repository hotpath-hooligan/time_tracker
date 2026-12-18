// FR-15: time on sites, from the Time Tracker browser extension (extension/), when it's installed in
// the browser the app is open in. Its content.js passes messages between this page and the extension.
import type { AppSession } from '../domain/appUse';
import type { ScreenEvent } from '../domain/sleep';

const EXTENSION = 'time-tracker-extension';
/** How long to wait for the extension to answer whether it's there. */
const HELLO_MS = 1000;
/** How long to wait for an answer once it's known to be there. Reading history can take a moment. */
const ANSWER_MS = 30_000;

/** A time a site was in front of the user (its tab focused, and not idle), epoch ms. */
export interface SiteSpan {
  site: string; // host name without "www."
  start: number;
  end: number;
}

/** A page opened on a site, from the browser's history. */
export interface SiteVisit {
  site: string;
  at: number; // epoch ms
}

export interface BrowserUsage {
  spans: SiteSpan[];
  /** When the computer was locked and unlocked, while the browser was running. */
  locks: (ScreenEvent & { kind: 'lock' | 'unlock' })[];
  /** When the extension began recording. Nothing is known about time on sites before it. */
  since: number;
}

export interface BrowserUse {
  /** The extension's version and when it began recording, or null when it isn't in this browser. */
  hello(): Promise<{ version: string; since: number } | null>;
  /** Time on sites from `from` to `to` (epoch ms), cut to fit it. */
  usage(from: number, to: number): Promise<BrowserUsage>;
  /** Pages opened from `from` to `to`, from history, so also before the extension was added. */
  visits(from: number, to: number): Promise<SiteVisit[]>;
}

/** Site spans as app sessions, with the site as the app, so FR-14's handling of apps applies. */
export function siteSessions(spans: readonly SiteSpan[]): AppSession[] {
  return spans.map((s) => ({ app: s.site, start: s.start, end: s.end }));
}

let nextId = 0;

function call<T>(method: string, params: unknown, timeoutMs: number): Promise<T> {
  const id = `${Date.now()}-${nextId++}`;
  return new Promise<T>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error(`No answer from the browser extension (${method})`));
    }, timeoutMs);
    const onMessage = (event: MessageEvent) => {
      const msg = event.data as { from?: string; id?: string; result?: T; error?: string } | null;
      if (event.source !== window || msg?.from !== EXTENSION || msg.id !== id) return;
      done();
      if (msg.error !== undefined) reject(new Error(msg.error));
      else resolve(msg.result as T);
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ to: EXTENSION, id, method, params }, location.origin);
  });
}

export function createBrowserUse(): BrowserUse {
  return {
    hello: () => call<{ version: string; since: number }>('hello', null, HELLO_MS).catch(() => null),
    usage: (from, to) => call<BrowserUsage>('usage', { from, to }, ANSWER_MS),
    visits: async (from, to) => (await call<{ visits: SiteVisit[] }>('visits', { from, to }, ANSWER_MS)).visits,
  };
}
