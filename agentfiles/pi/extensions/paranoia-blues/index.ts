// Entry point of the paranoia-blues extension for pi. Pi loads only this file
// (~/.pi/agent/extensions/paranoia-blues/index.ts); it composes the modules next to it.
// No npm dependencies: pi supplies its own API package, the rest is Node built-ins.

import { type ExtensionAPI, VERSION } from "@earendil-works/pi-coding-agent";
import { registerModes } from "./modes.ts";
import { registerTemporaryPathGuard } from "./temporary-path-guard.ts";
import { registerVeto } from "./veto.ts";

export default function paranoiaBlues(pi: ExtensionAPI): void {
  // Veto first. A throw in this function would discard every handler registered so far, so the
  // modules only register here and do their work later, inside their own handlers.
  registerVeto(pi);
  registerTemporaryPathGuard(pi, VERSION);
  registerModes(pi);
}
