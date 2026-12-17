// Pi's colors table is closed, but vars can also hold optional extension colors. Pi replaces
// theme.colors on a theme reload even when the Theme proxy itself stays the same.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir, type Theme } from "@earendil-works/pi-coding-agent";
import { type Color, parseColor } from "@earendil-works/pi-tui";

const Palettes = new WeakMap<Theme["colors"], Map<string, Color>>();

function loadPalette(theme: Theme): Map<string, Color> {
  const palette = new Map<string, Color>();
  try {
    const file = theme.sourcePath ?? (theme.name === "monty"
      ? join(getAgentDir(), "themes", "monty.json") : undefined);
    if (!file) return palette;
    const { vars } = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    for (const key of Object.keys(vars ?? {})) {
      if (!key.startsWith("ext.")) continue;
      let value = vars[key];
      const seen = new Set([key]);
      while (typeof value === "string" && Object.hasOwn(vars, value) && !seen.has(value)) {
        seen.add(value);
        value = vars[value];
      }
      if (typeof value === "string" && (!value || seen.has(value))) continue;
      try {
        palette.set(key, parseColor(value));
      } catch {
        // One bad optional color should not disable the other roles.
      }
    }
  } catch {
    // Built-ins, in-memory themes and unreadable files use Pi's own colors.
  }
  return palette;
}

/** vars["ext.<role>"], or undefined when the active theme doesn't supply it. */
export function themeColor(theme: Theme, role: string): Color | undefined {
  const colors = theme.colors;
  let palette = Palettes.get(colors);
  if (!palette) {
    palette = loadPalette(theme);
    Palettes.set(colors, palette);
  }
  return palette.get(`ext.${role}`);
}

/** Use vars["ext.<role>"] when supplied, otherwise the active theme's native token. */
export function extensionColor(theme: Theme, role: string, fallback: keyof Theme["colors"]): Color {
  return themeColor(theme, role) ?? theme.colors[fallback];
}
