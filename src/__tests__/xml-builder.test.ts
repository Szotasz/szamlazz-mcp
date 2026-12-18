import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCreateInvoiceXml, InvoiceBuyer } from "../xml-builder.js";

function build(buyer: InvoiceBuyer): string {
  return buildCreateInvoiceXml(
    { szamlaagentkulcs: "test-key", eszamla: true, szamlaLetoltes: false },
    { keltDatum: "2026-01-01", teljesitesDatum: "2026-01-01", fizetesiHataridoDatum: "2026-01-08", fizmod: "átutalás", penznem: "HUF", szamlaNyelve: "hu" },
    {},
    buyer,
    [{ megnevezes: "Teszt tétel", mennyiseg: 1, mennyisegiEgyseg: "db", nettoEgysegar: 1000, afakulcs: "27", nettoErtek: 1000, afaErtek: 270, bruttoErtek: 1270 }]
  );
}

function vevo(xml: string): string {
  const m = xml.match(/<vevo>([\s\S]*?)<\/vevo>/);
  assert.ok(m, "the XML has a <vevo> block");
  return m[1];
}

test("the buyer's tax status goes in <adoalany>, the schema's name", () => {
  const xml = build({ nev: "Vevő Kft.", irsz: "1111", telepules: "Budapest", cim: "Fő utca 1.", adpipipoalany: 1, adoszam: "12345678-2-42" });
  assert.match(vevo(xml), /<adoalany>1<\/adoalany>/);
  assert.doesNotMatch(xml, /adpipipoalany/);
});

test("<adoalany> stands where the schema's sequence has it: after sendEmail, before adoszam", () => {
  const v = vevo(build({ nev: "Vevő Kft.", irsz: "1111", telepules: "Budapest", cim: "Fő utca 1.", sendEmail: false, adpipipoalany: 1, adoszam: "12345678-2-42" }));
  const send = v.indexOf("<sendEmail>");
  const ado = v.indexOf("<adoalany>");
  const szam = v.indexOf("<adoszam>");
  assert.ok(send >= 0 && ado > send && szam > ado, v);
});

test("adoalany 0 (unknown) is sent, not dropped", () => {
  assert.match(vevo(build({ nev: "Vevő", irsz: "1111", telepules: "Budapest", cim: "Fő utca 1.", adpipipoalany: 0 })), /<adoalany>0<\/adoalany>/);
});

test("no tax status given: no <adoalany> tag at all", () => {
  const xml = build({ nev: "Vevő", irsz: "1111", telepules: "Budapest", cim: "Fő utca 1." });
  assert.doesNotMatch(xml, /adoalany/);
  assert.doesNotMatch(xml, /adpipipoalany/);
});
