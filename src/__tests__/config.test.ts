import { testHome } from "./local-env.js";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import {
  isHosted, loadConfig, saveConfig, getCompanyApiKey, sanitizeFilename, getSafePdfOutputDir,
  writePdfSafely, handlePdf, validatePdfOutputDir, MAX_PDF_SIZE, Config,
} from "../config.js";

const CONFIG_DIR = join(testHome, ".szamlazz-mcp");
const CONFIG_FILE = join(CONFIG_DIR, "companies.json");
const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");

beforeEach(() => rmSync(CONFIG_DIR, { recursive: true, force: true }));
after(() => rmSync(testHome, { recursive: true, force: true }));

test("local mode: not hosted when no Smithery variable is set", () => {
  assert.equal(isHosted, false);
});

test("loadConfig: the first call writes a default config, private to the user", () => {
  const config = loadConfig();
  assert.deepEqual(config, { companies: {}, pdfOutputDir: join(testHome, "Szamlak") });
  assert.deepEqual(JSON.parse(readFileSync(CONFIG_FILE, "utf-8")), config);
  if (process.platform !== "win32") {
    assert.equal(statSync(CONFIG_DIR).mode & 0o777, 0o700);
    assert.equal(statSync(CONFIG_FILE).mode & 0o777, 0o600);
  }
});

test("saveConfig: what is saved is loaded back, and no temporary file is left behind", () => {
  const config: Config = { companies: { a: { name: "A Kft.", apiKey: "k" } }, defaultCompany: "a", pdfOutputDir: join(testHome, "pdf") };
  saveConfig(config);
  assert.deepEqual(loadConfig(), config);
  assert.deepEqual(readdirSync(CONFIG_DIR), ["companies.json"]);
  if (process.platform !== "win32") assert.equal(statSync(CONFIG_FILE).mode & 0o777, 0o600);
});

test("getCompanyApiKey: the named company, else the default one", () => {
  const config: Config = { companies: { a: { name: "A", apiKey: "ka" }, b: { name: "B", apiKey: "kb" } }, defaultCompany: "a" };
  assert.deepEqual(getCompanyApiKey(config), { id: "a", company: { name: "A", apiKey: "ka" } });
  assert.deepEqual(getCompanyApiKey(config, "b"), { id: "b", company: { name: "B", apiKey: "kb" } });
});

test("getCompanyApiKey: no company and no default is an error", () => {
  assert.throws(() => getCompanyApiKey({ companies: {} }), /Nincs megadva cég/);
});

test("getCompanyApiKey: an unknown company is an error that lists the known ones", () => {
  const config: Config = { companies: { a: { name: "A", apiKey: "ka" }, b: { name: "B", apiKey: "kb" } } };
  assert.throws(() => getCompanyApiKey(config, "x"), /"x" cég nem található\. Elérhető cégek: a, b/);
  assert.throws(() => getCompanyApiKey({ companies: {} }, "x"), /\(nincs konfigurálva\)/);
});

test("sanitizeFilename: no path separators, no parent references, no reserved characters", () => {
  assert.equal(sanitizeFilename("E-TST-2026-1"), "E-TST-2026-1");
  assert.equal(sanitizeFilename("../../etc/passwd"), "_-_-etc-passwd");
  assert.equal(sanitizeFilename("a\\b/c"), "a-b-c");
  assert.equal(sanitizeFilename('a<b>c:d"e|f?g*h'), "a_b_c_d_e_f_g_h");
  assert.equal(sanitizeFilename("a\0b"), "ab");
  assert.equal(sanitizeFilename("  szóköz  "), "szóköz");
  assert.equal(sanitizeFilename(""), "unnamed");
  assert.equal(sanitizeFilename("   "), "unnamed");
});

test("getSafePdfOutputDir: company and subfolder under the base folder, even with a hostile name", () => {
  const base = join(testHome, "Szamlak");
  const config: Config = { companies: {}, pdfOutputDir: base };
  assert.equal(getSafePdfOutputDir(config, "Példa Kft."), join(base, "Példa Kft."));
  assert.equal(getSafePdfOutputDir(config, "Példa Kft.", "nyugtak"), join(base, "Példa Kft.", "nyugtak"));
  const hostile = getSafePdfOutputDir(config, "../../..", "../x");
  assert.ok(hostile.startsWith(base + sep), hostile);
});

test("getSafePdfOutputDir: without a configured folder, ~/Szamlak", () => {
  assert.equal(getSafePdfOutputDir({ companies: {} }, "A"), join(testHome, "Szamlak", "A"));
});

test("writePdfSafely: the PDF is written as <name>.pdf, the folder is created", () => {
  const dir = join(testHome, "out", "deep");
  const p = writePdfSafely(dir, "E-1/../2", PDF);
  assert.equal(p, join(dir, "E-1-_-2.pdf"));
  assert.deepEqual(readFileSync(p), PDF);
});

test("writePdfSafely and handlePdf: a PDF over the limit is refused, nothing is written", () => {
  const big = Buffer.alloc(MAX_PDF_SIZE + 1);
  const dir = join(testHome, "big");
  assert.throws(() => writePdfSafely(dir, "x", big), /meghaladja/);
  assert.throws(() => handlePdf({ companies: {}, pdfOutputDir: dir }, "A", "x", big), /meghaladja/);
  assert.equal(existsSync(dir), false);
});

test("handlePdf: in local mode the PDF goes to disk, no base64 in the answer", () => {
  const base = join(testHome, "Szamlak");
  const r = handlePdf({ companies: {}, pdfOutputDir: base }, "A Kft.", "E-1", PDF, "nyugtak");
  assert.deepEqual(r, { pdfPath: join(base, "A Kft.", "nyugtak", "E-1.pdf") });
  assert.deepEqual(readFileSync(r.pdfPath!), PDF);
});

test("validatePdfOutputDir: inside the home folder or /tmp only", () => {
  assert.doesNotThrow(() => validatePdfOutputDir(testHome));
  assert.doesNotThrow(() => validatePdfOutputDir(join(testHome, "Szamlak")));
  if (process.platform !== "win32") assert.doesNotThrow(() => validatePdfOutputDir("/tmp/szamlak"));
  assert.throws(() => validatePdfOutputDir("/etc"), /csak a home könyvtáron/);
  assert.throws(() => validatePdfOutputDir(join(testHome, "..", "masik")), /csak a home könyvtáron/);
  assert.throws(() => validatePdfOutputDir(testHome + "-szomszed"), /csak a home könyvtáron/);
});
