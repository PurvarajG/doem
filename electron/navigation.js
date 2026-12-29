"use strict";

/** Which addresses the app's windows may show, and which may be handed to the system. */

function parse(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** True only for a page on the local server itself. */
function isOwnPage(url, serverUrl) {
  const target = parse(url);
  const server = parse(serverUrl);
  return Boolean(target && server && target.origin === server.origin);
}

function opensOutside(url) {
  return ["http:", "https:", "mailto:"].includes(parse(url)?.protocol);
}

module.exports = { isOwnPage, opensOutside };
