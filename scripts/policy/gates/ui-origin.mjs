import { readFileSync } from "node:fs";

import {
  AUDIT,
  INVENTORY,
  ORIGINS,
  UI_DIR,
  inventory,
  uiComponentFiles,
} from "../lib/inventory.mjs";
import { fail, ok } from "../lib/report.mjs";
import { moduleSpecifiers, registryImport } from "../lib/source.mjs";

export function checkUiOrigin() {
  const files = uiComponentFiles();
  const rows = inventory();
  if (!rows) {
    return fail(
      `ui-origin: ${AUDIT} has no "${INVENTORY}" table, so no component declares an origin.`,
    );
  }
  const origins = new Map();
  for (const row of rows) {
    if (!origins.has(row.component)) origins.set(row.component, row);
  }
  let failed = 0;
  let checked = 0;
  for (const file of files) {
    const path = `${UI_DIR}/${file}`;
    const row = origins.get(file);
    if (!row) {
      failed += 1;
      fail(
        `ui-origin: ${path} declares no origin. Add a row to the "${INVENTORY}" table in ` +
          `${AUDIT} naming animate-ui, shadcn, composition or custom.`,
      );
      continue;
    }
    const origin = row.origin;
    if (!ORIGINS.includes(origin)) {
      failed += 1;
      fail(
        `ui-origin: ${path} declares origin "${origin}"; expected one of ${ORIGINS.join(", ")}.`,
      );
      continue;
    }
    checked += 1;
    // Shortcut, deliberately narrow: only a registry claim is cross-checked, and
    // only for a file that composes components from outside the approved set.
    // A registry component can legitimately be native markup (input, textarea,
    // card), so rendering no capitalised element is not a contradiction.
    if (origin === "shadcn" || origin === "animate-ui") {
      const source = readFileSync(path, "utf8");
      const fromRegistry = moduleSpecifiers(source).some((specifier) =>
        registryImport.test(specifier),
      );
      const composes = /<\s*[A-Z]/.test(source);
      if (!fromRegistry && composes) {
        failed += 1;
        fail(
          `ui-origin: ${path} claims ${origin} but imports no radix-ui, @radix-ui/*, ` +
            "@animate-ui/react or @/components/ui module and composes foreign components. " +
            "Declare composition (approved parts) or custom with a reason.",
        );
      }
    }
  }
  if (!failed)
    ok(`ui-origin: all ${checked} component files declare a known origin`);
}
