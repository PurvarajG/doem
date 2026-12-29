/** The server only listens on this Mac, so these are the only names it has. */
const OWN_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const READ_ONLY = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * True when a request comes from another web page. Any site open in a browser
 * can send requests to a local port, so this is what keeps it out.
 *
 * A Host that is not this Mac means a site has pointed its own name at
 * 127.0.0.1 (DNS rebinding), which would let it read as well as write.
 * Callers with no Origin are programs, not pages: the menu bar, the smoke
 * script, a calendar app fetching the feed.
 */
export function isForeignRequest(method: string, headers: Headers): boolean {
  const host = headers.get("host") ?? "";
  if (!OWN_HOST.test(host)) return true;
  if (READ_ONLY.has(method)) return false;

  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = headers.get("origin");
  return origin !== null && origin.toLowerCase() !== `http://${host.toLowerCase()}`;
}
