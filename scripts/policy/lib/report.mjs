/** Shared reporting for every policy gate: one `ok`/`FAIL` line per check. */
export const failures = [];
export const ok = (message) => console.log(`ok   ${message}`);
export const fail = (message) => {
  console.log(`FAIL ${message}`);
  failures.push(message);
};
