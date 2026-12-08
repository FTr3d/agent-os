import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { recoveryPolicySignature } from "../server/recovery-policy.js";

/**
 * Test fixture only: seed an explicitly reviewed empty policy so existing
 * application tests exercise normal capture/write behavior. Production code
 * never calls this; the C1 regression test deliberately omits it.
 */
export function seedReviewedPolicySync(
  dataRoot: string,
  workspaceId = "x-canonical",
): void {
  const includes: string[] = [];
  const at = new Date().toISOString();
  mkdirSync(join(dataRoot, "state"), { recursive: true });
  writeFileSync(
    join(dataRoot, "state", "recovery-policy.json"),
    JSON.stringify(
      {
        version: 1,
        workspaces: {
          [workspaceId]: {
            includes,
            updatedAt: at,
            reviewed: true,
            reviewedAt: at,
            reviewedSignature: recoveryPolicySignature(includes),
          },
        },
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
}
