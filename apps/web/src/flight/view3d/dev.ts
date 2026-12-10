/**
 * What the page tells a script that drives it (the capture script, the PM's
 * audit): a plain object on `window.__flight3d`, written only in development.
 */

declare global {
  interface Window {
    __flight3d?: Record<string, unknown>;
  }
}

export const DEV: boolean = import.meta.env.DEV;

/** Merges values into `window.__flight3d`. Does nothing outside development. */
export function publish(values: Record<string, unknown>): void {
  if (!DEV || typeof window === "undefined") return;
  window.__flight3d = { ...window.__flight3d, ...values };
}

/** A query parameter of the page, in development only. */
export function devParam(name: string): string | null {
  if (!DEV || typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}
