import { mkdirSync } from "node:fs";
import { seedReviewedPolicySync } from "../policy-fixture";

const root = process.env.AGENT_OS_DATA_DIR ?? ".playwright-data";
mkdirSync(root, { recursive: true });
seedReviewedPolicySync(root);
