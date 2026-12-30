import { test } from "node:test";
import assert from "node:assert/strict";
import { XMLParser } from "fast-xml-parser";
import {
  buildCreateInvoiceXml, buildReverseInvoiceXml, buildRegisterPaymentXml, buildGetInvoicePdfXml, buildGetInvoiceDataXml,
  buildDeleteProformaXml, buildCreateReceiptXml, buildReverseReceiptXml, buildGetReceiptXml, buildSendReceiptXml,
} from "../xml-builder.js";

const parse = (xml: string) => new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(xml);
const ITEM = { megnevezes: "Tétel", mennyiseg: 2, mennyisegiEgyseg: "db", nettoEgysegar: 500, afakulcs: "27", nettoErtek: 1000, afaErtek: 270, bruttoErtek: 1270 };
const HEADER = { keltDatum: "2026-01-01", teljesitesDatum: "2026-01-01", fizetesiHataridoDatum: "2026-01-08", fizmod: "átutalás" };
const BUYER = { nev: "Vevő", irsz: "1111", telepules: "Budapest", cim: "Fő utca 1." };

test("special characters are escaped, and the XML still parses back to the same text", () => {
  const nasty = `Kovács & Fia <"Bt.">'s`;
  const xml = buildCreateInvoiceXml({ szamlaagentkulcs: "k" }, { ...HEADER, megjegyzes: nasty }, {}, { ...BUYER, nev: nasty }, [{ ...ITEM, megnevezes: nasty }]);
  assert.match(xml, /<nev>Kovács &amp; Fia &lt;&quot;Bt\.&quot;&gt;&apos;s<\/nev>/);
  assert.doesNotMatch(xml, /<nev>Kovács & /);
  const doc = parse(xml).xmlszamla;
  assert.equal(doc.vevo.nev, nasty);
  assert.equal(doc.fejlec.megjegyzes, nasty);
  assert.equal(doc.tetelek.tetel.megnevezes, nasty);
});

test("create invoice: the defaults (e-invoice, download, HUF, Hungarian, valaszVerzio 2)", () => {
  const doc = parse(buildCreateInvoiceXml({ szamlaagentkulcs: "k" }, HEADER, {}, BUYER, [ITEM])).xmlszamla;
  assert.deepEqual(doc.beallitasok, { szamlaagentkulcs: "k", eszamla: "true", szamlaLetoltes: "true", valaszVerzio: "2" });
  assert.equal(doc.fejlec.penznem, "HUF");
  assert.equal(doc.fejlec.szamlaNyelve, "hu");
});

test("create invoice: unset and empty values leave no tag, false and 0 stay", () => {
  const xml = buildCreateInvoiceXml({ szamlaagentkulcs: "k", eszamla: false }, { ...HEADER, megjegyzes: "", arfolyam: 0 }, { bank: undefined }, BUYER, [ITEM]);
  assert.doesNotMatch(xml, /<megjegyzes>/);
  assert.doesNotMatch(xml, /<bank>/);
  assert.match(xml, /<eszamla>false<\/eszamla>/);
  assert.match(xml, /<arfolyam>0<\/arfolyam>/);
});

test("create invoice: one <tetel> per item, in order", () => {
  const doc = parse(buildCreateInvoiceXml({ szamlaagentkulcs: "k" }, HEADER, {}, BUYER, [ITEM, { ...ITEM, megnevezes: "Második" }])).xmlszamla;
  assert.deepEqual(doc.tetelek.tetel.map((t: { megnevezes: string }) => t.megnevezes), ["Tétel", "Második"]);
});

test("reverse invoice: storno type SS by default, empty seller and buyer", () => {
  const doc = parse(buildReverseInvoiceXml({ szamlaagentkulcs: "k", szamlaszam: "E-1", keltDatum: "2026-01-02", teljesitesDatum: "2026-01-02" })).xmlszamlast;
  assert.deepEqual(doc.fejlec, { szamlaszam: "E-1", keltDatum: "2026-01-02", teljesitesDatum: "2026-01-02", tipus: "SS" });
  assert.equal(doc.elado, "");
  assert.equal(doc.vevo, "");
});

test("each request has its own root element and namespace", () => {
  const roots: [string, string][] = [
    [buildCreateInvoiceXml({ szamlaagentkulcs: "k" }, HEADER, {}, BUYER, [ITEM]), "xmlszamla"],
    [buildReverseInvoiceXml({ szamlaagentkulcs: "k", szamlaszam: "E", keltDatum: "d", teljesitesDatum: "d" }), "xmlszamlast"],
    [buildRegisterPaymentXml({ szamlaagentkulcs: "k", szamlaszam: "E", payments: [] }), "xmlszamlakifiz"],
    [buildGetInvoicePdfXml({ szamlaagentkulcs: "k", szamlaszam: "E" }), "xmlszamlapdf"],
    [buildGetInvoiceDataXml({ szamlaagentkulcs: "k", szamlaszam: "E" }), "xmlszamlaxml"],
    [buildDeleteProformaXml({ szamlaagentkulcs: "k", szamlaszam: "E" }), "xmlszamladbkdel"],
    [buildCreateReceiptXml({ szamlaagentkulcs: "k", header: { elotag: "NY", fizmod: "k" }, items: [] }), "xmlnyugtacreate"],
    [buildReverseReceiptXml({ szamlaagentkulcs: "k", nyugtaszam: "NY" }), "xmlnyugtast"],
    [buildGetReceiptXml({ szamlaagentkulcs: "k", nyugtaszam: "NY" }), "xmlnyugtaget"],
    [buildSendReceiptXml({ szamlaagentkulcs: "k", nyugtaszam: "NY", email: "a@b.hu" }), "xmlnyugtasend"],
  ];
  for (const [xml, root] of roots) {
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), root);
    const doc = parse(xml);
    assert.ok(doc[root], `${root} is the root`);
    assert.equal(doc[root]["@_xmlns"], `http://www.szamlazz.hu/${root}`);
  }
});

test("get invoice PDF / data: valaszVerzio 2 and pdf=false by default", () => {
  assert.equal(parse(buildGetInvoicePdfXml({ szamlaagentkulcs: "k", szamlaszam: "E" })).xmlszamlapdf.valaszVerzio, "2");
  assert.equal(parse(buildGetInvoiceDataXml({ szamlaagentkulcs: "k", szamlaszam: "E" })).xmlszamlaxml.pdf, "false");
});

test("receipts: pdfLetoltes defaults to false on create and storno, true on get", () => {
  assert.equal(parse(buildCreateReceiptXml({ szamlaagentkulcs: "k", header: { elotag: "NY", fizmod: "k" }, items: [] })).xmlnyugtacreate.beallitasok.pdfLetoltes, "false");
  assert.equal(parse(buildReverseReceiptXml({ szamlaagentkulcs: "k", nyugtaszam: "NY" })).xmlnyugtast.beallitasok.pdfLetoltes, "false");
  assert.equal(parse(buildGetReceiptXml({ szamlaagentkulcs: "k", nyugtaszam: "NY" })).xmlnyugtaget.beallitasok.pdfLetoltes, "true");
});

test("create receipt: HUF by default, items with their own fields", () => {
  const doc = parse(
    buildCreateReceiptXml({
      szamlaagentkulcs: "k",
      header: { elotag: "NY", fizmod: "készpénz", hivasAzonosito: "h-1" },
      items: [{ megnevezes: "Kávé", azonosito: "K1", mennyiseg: 1, mennyisegiEgyseg: "db", nettoEgysegar: 400, netto: 400, afakulcs: "27", afa: 108, brutto: 508 }],
    })
  ).xmlnyugtacreate;
  assert.equal(doc.fejlec.penznem, "HUF");
  assert.equal(doc.fejlec.hivasAzonosito, "h-1");
  assert.deepEqual(doc.tetelek.tetel, { megnevezes: "Kávé", azonosito: "K1", mennyiseg: "1", mennyisegiEgyseg: "db", nettoEgysegar: "400", netto: "400", afakulcs: "27", afa: "108", brutto: "508" });
});
