import { testHome } from "./local-env.js";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { addCompanySchema, addCompany, listCompanies, removeCompany, setDefaultCompany, setPdfOutputDir } from "../tools/company.js";

const CONFIG_DIR = join(testHome, ".szamlazz-mcp");
const stored = () => JSON.parse(readFileSync(join(CONFIG_DIR, "companies.json"), "utf-8"));

beforeEach(() => rmSync(CONFIG_DIR, { recursive: true, force: true }));
after(() => rmSync(testHome, { recursive: true, force: true }));

test("list_companies: with no company, a hint to add_company", () => {
  const out = JSON.parse(listCompanies());
  assert.match(out.message, /add_company/);
  assert.equal(out.companies, undefined);
});

test("add_company: the first company becomes the default one and is saved", () => {
  const out = JSON.parse(addCompany({ id: "elso-kft", name: "Első Kft.", apiKey: "k1" }));
  assert.equal(out.isDefault, true);
  assert.deepEqual(stored().companies["elso-kft"], { name: "Első Kft.", apiKey: "k1" });
  assert.equal(stored().defaultCompany, "elso-kft");
});

test("add_company: a second one stays non-default unless asked; a duplicate id is refused", () => {
  addCompany({ id: "a", name: "A", apiKey: "ka" });
  assert.equal(JSON.parse(addCompany({ id: "b", name: "B", apiKey: "kb" })).isDefault, false);
  assert.equal(JSON.parse(addCompany({ id: "c", name: "C", apiKey: "kc", setAsDefault: true })).isDefault, true);
  assert.match(JSON.parse(addCompany({ id: "a", name: "Másik", apiKey: "x" })).error, /már létezik/);
  assert.equal(stored().companies.a.name, "A");
  assert.equal(stored().defaultCompany, "c");
});

test("list_companies: ids, names and the default flag; the API key is never listed", () => {
  addCompany({ id: "a", name: "A", apiKey: "titkos-kulcs" });
  addCompany({ id: "b", name: "B", apiKey: "titkos-kulcs" });
  const raw = listCompanies();
  assert.doesNotMatch(raw, /titkos-kulcs/);
  const out = JSON.parse(raw);
  assert.deepEqual(out.companies, [
    { id: "a", name: "A", isDefault: true },
    { id: "b", name: "B", isDefault: false },
  ]);
  assert.equal(out.defaultCompany, "a");
  assert.equal(out.pdfOutputDir, join(testHome, "Szamlak"));
});

test("add_company schema: lowercase letters, digits and hyphens only", () => {
  const ok = { name: "A", apiKey: "k" };
  assert.equal(addCompanySchema.safeParse({ ...ok, id: "sajat-ceg-2" }).success, true);
  for (const id of ["Sajat", "saját", "-ceg", "ceg-", "a", "ceg ceg", "../x"]) {
    assert.equal(addCompanySchema.safeParse({ ...ok, id }).success, false, id);
  }
  assert.equal(addCompanySchema.safeParse({ id: "ab", name: "", apiKey: "k" }).success, false);
  assert.equal(addCompanySchema.safeParse({ id: "ab", name: "A", apiKey: "" }).success, false);
});

test("remove_company: removing the default hands the default to a remaining company", () => {
  addCompany({ id: "a", name: "A", apiKey: "ka" });
  addCompany({ id: "b", name: "B", apiKey: "kb" });
  const out = JSON.parse(removeCompany({ id: "a" }));
  assert.equal(out.newDefault, "b");
  assert.deepEqual(Object.keys(stored().companies), ["b"]);
  assert.equal(JSON.parse(removeCompany({ id: "b" })).newDefault, null);
  assert.equal(stored().defaultCompany, undefined);
});

test("remove_company: an unknown id is an error, nothing changes", () => {
  addCompany({ id: "a", name: "A", apiKey: "ka" });
  assert.match(JSON.parse(removeCompany({ id: "x" })).error, /nem található/);
  assert.deepEqual(Object.keys(stored().companies), ["a"]);
});

test("set_default_company: a known id becomes the default, an unknown one lists the known ids", () => {
  addCompany({ id: "a", name: "A", apiKey: "ka" });
  addCompany({ id: "b", name: "B", apiKey: "kb" });
  assert.match(JSON.parse(setDefaultCompany({ id: "b" })).message, /"B" \(b\)/);
  assert.equal(stored().defaultCompany, "b");
  assert.match(JSON.parse(setDefaultCompany({ id: "x" })).error, /Elérhető: a, b/);
  assert.equal(stored().defaultCompany, "b");
});

test("set_pdf_output_dir: a folder in the home directory is saved, one outside is refused", () => {
  const dir = join(testHome, "Dokumentumok", "Szamlak");
  setPdfOutputDir({ path: dir });
  assert.equal(stored().pdfOutputDir, dir);
  assert.throws(() => setPdfOutputDir({ path: "/etc/szamlak" }), /csak a home könyvtáron/);
  assert.equal(stored().pdfOutputDir, dir);
});
