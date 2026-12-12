/** Any origin works here: it only has to come back unchanged for a same-site path. */
const SAME_ORIGIN = "http://same-origin.invalid";

/**
 * Where to go after signing in or up. The proxy sends signed-out visitors to
 * `/sign-in?next=<path>`; only same-origin paths are honored, so a crafted
 * link cannot bounce a fresh session to another site.
 */
export function safeNext(value: string | string[] | undefined | null): string | null {
  const next = Array.isArray(value) ? value[0] : value;
  if (!next || !next.startsWith("/") || next.startsWith("//")) return null;
  // Browsers treat "\\" as "/" and drop tabs and newlines while parsing a URL,
  // so "/\\host" and "/<tab>/host" both end up as "//host": another site.
  if (/[\u0000-\u001f\\]/.test(next)) return null;
  try {
    if (new URL(next, SAME_ORIGIN).origin !== SAME_ORIGIN) return null;
  } catch {
    return null;
  }
  // the auth pages themselves would just redirect again
  if (/^\/sign-(in|up)(\/|\?|$)/.test(next)) return null;
  return next;
}

export const AFTER_AUTH = "/library";

/** `/sign-in` or `/sign-up`, keeping `next` when there is one. */
export function authHref(page: "/sign-in" | "/sign-up", next: string | null): string {
  return next ? `${page}?next=${encodeURIComponent(next)}` : page;
}
