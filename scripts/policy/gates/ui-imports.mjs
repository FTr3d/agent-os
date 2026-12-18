import { existsSync, readFileSync } from "node:fs";

import { fail, ok } from "../lib/report.mjs";
import { moduleSpecifiers, walk } from "../lib/source.mjs";

/**
 * The npm package "cn" is a class-name helper that shadowed the local one once
 * already; importing it silently changes every className join. The rule is
 * stated by what the import resolves to, not by the local binding name.
 */
export function checkUiImports() {
  const files = walk("src").filter((path) => /\.tsx?$/.test(path));
  const offenders = [];
  for (const file of files) {
    for (const specifier of moduleSpecifiers(readFileSync(file, "utf8"))) {
      if (specifier === "cn" || specifier.startsWith("cn/")) {
        offenders.push(`${file} imports from "${specifier}"`);
      }
    }
  }
  if (offenders.length) {
    fail(
      `ui-imports: import cn from "@/lib/utils", not the npm package: ${offenders.join("; ")}`,
    );
  } else {
    ok(`ui-imports: ${files.length} src files import no module named "cn"`);
  }

  if (!existsSync("package.json")) return;
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const sections = ["dependencies", "devDependencies", "optionalDependencies"];
  const declared = sections.filter((section) => pkg?.[section]?.cn);
  if (declared.length) {
    fail(
      `ui-imports: package.json declares "cn" in ${declared.join(", ")}. ` +
        "cn comes from src/lib/utils.ts — delete the dependency.",
    );
  } else {
    ok("ui-imports: package.json declares no dependency named cn");
  }
}
