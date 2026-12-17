import * as os from "node:os";
import * as path from "node:path";

// A leading `~` or `~/` as the home directory; any other path unchanged.
export function expandHome(file: string): string {
  if (file === "~") return os.homedir();
  return file.startsWith("~/") ? path.join(os.homedir(), file.slice(2)) : file;
}
