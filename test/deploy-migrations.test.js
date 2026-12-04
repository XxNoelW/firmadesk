const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const script = path.join(__dirname, "..", "firmadesk-api", "scripts", "read_applied_migrations.py");

function run(stdout, stderr = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fd-mig-"));
  const out = path.join(dir, "out.txt");
  const err = path.join(dir, "err.txt");
  fs.writeFileSync(out, stdout);
  fs.writeFileSync(err, stderr);
  return execFileSync("python3", [script, out, err], { encoding: "utf8" }).trim();
}

test("missing d1_migrations on stdout is an empty applied set", () => {
  const stdout = '\n{\n  "error": {\n    "text": "no such table: d1_migrations: SQLITE_ERROR"\n  }\n}\n';
  assert.equal(run(stdout, ""), "");
});

test("applied names are listed from a successful json payload", () => {
  const stdout = JSON.stringify([
    { success: true, results: [{ name: "0001_init.sql" }], meta: {} },
  ]);
  assert.equal(run(stdout), "0001_init.sql");
});
