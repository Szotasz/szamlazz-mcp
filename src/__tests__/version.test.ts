import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The version the MCP server reports (src/index.ts createServer) is the package's version, and both release notes
// sections name it: a bump that misses one of them fails here. Read as text: importing index.ts starts the server.
const root = join(__dirname, "..", "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf-8")) as { version: string };
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf-8")) as { version: string; packages: Record<string, { version?: string }> };

test("the server reports the package version", () => {
  const src = readFileSync(join(root, "src", "index.ts"), "utf-8");
  const m = src.match(/name: "szamlazz-hu",\s*version: "([^"]+)"/);
  assert.ok(m, "the McpServer version literal is not found in src/index.ts");
  assert.equal(m[1], pkg.version);
});

test("the lock file carries the package version", () => {
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
});

test("the release notes have a section for the package version", () => {
  const notes = readFileSync(join(root, "CHANGELOG.md"), "utf-8");
  assert.ok(notes.split("\n").includes(`## ${pkg.version}`), `CHANGELOG.md has no "## ${pkg.version}" section`);
});
