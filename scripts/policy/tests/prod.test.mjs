/** Regression checks for the `prod` gate. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { check, fixture } from "./helpers.mjs";

test("prod passes only for a refusal that names the missing password", () => {
  const { dir, write } = fixture();
  write(
    "dist-server/server/index.js",
    'console.error("Refusing to serve a network app without authentication: set AGENT_OS_PASSWORD.");\nprocess.exit(1);\n',
  );
  assert.equal(check(dir, ["prod"]).code, 0);
});

test("prod fails for a non-zero exit without the auth message", () => {
  const { dir, write } = fixture();
  write("dist-server/server/index.js", 'throw new Error("boom");\n');
  const run = check(dir, ["prod"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /without the auth message/);
});

test("prod fails for a process that stays up", () => {
  const { dir, write } = fixture();
  write("dist-server/server/index.js", "setInterval(() => {}, 1000);\n");
  const run = check(dir, ["prod"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /did not exit within 500ms/);
});
