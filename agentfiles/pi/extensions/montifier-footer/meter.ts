// The percentage and window size sit inside the meter. Split the text at the fill boundary
// so each side can use contrasting ink, even when the boundary passes through a number.
const MeterCells = 16;
const PartialCell = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
// Context use, in percent, at which the meter turns amber and then red.
const ContextWarning = 70;
const ContextError = 90;

export function contextMeter(usage: number, window: string) {
  const percent = Math.round(usage);
  const label = `${percent}% · ${window}`;
  const start = Math.floor((MeterCells - label.length) / 2);
  const text = label.padStart(start + label.length).padEnd(MeterCells);
  const units = Math.round(Math.max(0, Math.min(100, usage)) * MeterCells * 8 / 100);
  const boundary = Math.floor(units / 8);
  // Keep eighth-cell precision in the padding, but never paint over a digit. A partial
  // block needs the fill color as its foreground, unlike the text on the unfilled track.
  const inLabel = boundary >= start && boundary < start + label.length;
  const fraction = inLabel ? "" : PartialCell[units % 8]!;
  return {
    label,
    tone: percent >= ContextError ? "error" : percent >= ContextWarning ? "warning" : "accent",
    filled: text.slice(0, boundary),
    fraction,
    track: text.slice(boundary + fraction.length),
  } as const;
}
