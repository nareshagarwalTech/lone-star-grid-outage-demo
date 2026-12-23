// The presenter passcode, asked for once and kept in this browser. The server decides; this only carries it.
const KEY = "lsg-presenter";
export const PASSCODE_HEADER = "X-Presenter-Passcode";

let memory = ""; // a private window may refuse storage
export function getPasscode(): string {
  try { return localStorage.getItem(KEY) ?? memory; } catch { return memory; }
}
export function savePasscode(v: string) {
  memory = v;
  try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* kept in memory */ }
}

type Ask = (message: string) => Promise<string | null>;
let ask: Ask | null = null;
let open: Promise<string | null> | null = null;
/** The dialog in <Shell> registers itself here. */
export function setPasscodePrompt(f: Ask | null) { ask = f; }

/** Ask the person for the passcode. Requests that fail together share one dialog. Null when they cancel. */
export function askPasscode(message: string): Promise<string | null> {
  if (!ask) return Promise.resolve(null);
  open ??= ask(message).finally(() => { open = null; });
  return open;
}
