// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");

/** The body of the first rule whose selector starts a line with `selector`. */
function rule(selector: string): string {
  const start = css.search(new RegExp(`^ *${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{`, "m"));
  if (start < 0) throw new Error(`no rule for ${selector}`);
  return css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
}

describe("native controls follow the theme", () => {
  it("both dark blocks switch the scheme that date and time icons are drawn in", () => {
    expect(rule(":root")).toMatch(/--scheme: light;/);
    expect(rule(':root:not([data-theme="light"])')).toMatch(/--scheme: dark;/);
    expect(rule(':root[data-theme="dark"]')).toMatch(/--scheme: dark;/);
  });

  it("is set on body, never on the root, which would paint the see-through capture window", () => {
    expect(rule("body")).toMatch(/color-scheme: var\(--scheme\);/);
    expect(css.match(/^\s*color-scheme:/gm)).toHaveLength(1);
  });
});
