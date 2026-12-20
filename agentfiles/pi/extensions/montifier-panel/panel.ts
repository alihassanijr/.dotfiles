// Hidden participates in the keyboard cycle. Off can only be reversed by /montifier-panel.
export type PanelMode = "brief" | "detailed" | "hidden" | "off";

export function cycle(mode: PanelMode): PanelMode {
  switch (mode) {
    case "brief": return "detailed";
    case "detailed": return "hidden";
    case "hidden": return "brief";
    case "off": return "off";
  }
}

export function toggle(mode: PanelMode): PanelMode {
  return mode === "off" ? "brief" : "off";
}

// Use the local calendar date as well as the local clock, even near a UTC day boundary.
export function refreshTime(stamp: number | undefined): string {
  if (stamp === undefined) return "unavailable";
  const local = new Date(stamp);
  const month = String(local.getMonth() + 1).padStart(2, "0");
  const day = String(local.getDate()).padStart(2, "0");
  return `${local.getFullYear()}-${month}-${day} ${local.toTimeString().slice(0, 8)}`;
}

// A registered tool is evidence of discovery, not of a current login. Count only tools
// exposed by Pi's built-in MCP client, not resource helpers or withdrawn tools.
interface CatalogTool {
  namespace?: { name: string };
  sourceInfo: { source: string; path?: string };
  exposure: string;
}

export function catalog(tools: readonly CatalogTool[]): string[] {
  const counts = new Map<string, number>();
  for (const { namespace, sourceInfo, exposure } of tools) {
    if (sourceInfo.source !== "builtin" || sourceInfo.path !== "builtin:mcp" ||
        exposure === "hidden" || !namespace?.name.startsWith("mcp__")) continue;
    const name = namespace.name.slice(5);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].sort(([first], [second]) => first.localeCompare(second))
    .map(([name, count]) => `${name} (${count})`);
}
