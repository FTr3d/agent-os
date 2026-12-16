import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  recoveryPolicySignature,
  recoveryReviewRecordPath,
} from "../../domain/workspace/recovery-policy.js";
import { createDemoApi } from "../../src/client/demo";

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
  const signature = recoveryPolicySignature(includes);
  const recordPath = recoveryReviewRecordPath(dataRoot, workspaceId);
  mkdirSync(dirname(recordPath), { recursive: true });
  writeFileSync(
    recordPath,
    JSON.stringify(
      {
        version: 1,
        workspaceId,
        state: "committed",
        signature,
        at,
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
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
            reviewedSignature: signature,
          },
        },
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
}

/** Test fixture only: seed a reviewed demo policy before mutations. */
export function seedReviewedDemoPolicy(storage: {
  setItem(key: string, value: string): void;
}): void {
  const at = new Date().toISOString();
  storage.setItem(
    "agent-os-demo-recovery-policy-v1",
    JSON.stringify({
      includes: [],
      updatedAt: at,
      reviewed: true,
      reviewedAt: at,
      signature: JSON.stringify({ includes: [], defaults: "demo-v1" }),
    }),
  );
}

export function reviewedDemoApi(storage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}) {
  try {
    seedReviewedDemoPolicy(storage);
  } catch {
    // Some tests intentionally use unwritable storage; the gate then reports
    // policy/storage failure without hiding the storage error.
  }
  return createDemoApi(storage);
}
