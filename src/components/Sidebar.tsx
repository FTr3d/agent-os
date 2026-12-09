// The sidebar markup was replaced by the shell strip and panel (minimal-shell
// Task 1). Today.tsx still imports the Surface type from this module, so the
// type re-export stays here; the strip itself lives in ShellStrip.tsx.
export type { Surface } from "../navigation";
