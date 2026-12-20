import "./hosted-env.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { buildCreateInvoiceXml, buildReverseInvoiceXml, buildRegisterPaymentXml, buildSendReceiptXml } from "../xml-builder.js";
import { initHostedConfig } from "../config.js";
import { createInvoiceSchema, reverseInvoiceSchema, getInvoiceData, createInvoice } from "../tools/invoice.js";
import { createReceipt, reverseReceipt, getReceipt } from "../tools/receipt.js";

// Synthetic samples, no live call: the fetch below never leaves the process (#4).
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function mockFetch(body: string, contentType = "application/octet-stream"): void {
  globalThis.fetch = (async () =>
    new Response(new Uint8Array(Buffer.from(body, "utf-8")), { status: 200, headers: { "content-type": contentType } })) as typeof fetch;
}

const ITEM = { megnevezes: "Teszt tétel", mennyiseg: 1, mennyisegiEgyseg: "db", nettoEgysegar: 1000, afakulcs: "27", nettoErtek: 1000, afaErtek: 270, bruttoErtek: 1270 };
const INVOICE_INPUT = {
  keltDatum: "2026-01-01", teljesitesDatum: "2026-01-01", fizetesiHataridoDatum: "2026-01-08", fizmod: "átutalás",
  vevoNev: "Vevő Kft.", vevoIrsz: "1111", vevoTelepules: "Budapest", vevoCim: "Fő utca 1.", tetelek: [ITEM],
};

// Point 4: irsz, telepules and cim are minOccurs=1 in vevoTipus.
for (const key of ["vevoIrsz", "vevoTelepules", "vevoCim"] as const) {
  test(`create_invoice: ${key} is required (missing or empty is rejected)`, () => {
    const missing: Record<string, unknown> = { ...INVOICE_INPUT };
    delete missing[key];
    assert.equal(createInvoiceSchema.safeParse(missing).success, false);
    assert.equal(createInvoiceSchema.safeParse({ ...INVOICE_INPUT, [key]: "" }).success, false);
  });
}

test("create_invoice: a full buyer address passes the schema", () => {
  assert.equal(createInvoiceSchema.safeParse(INVOICE_INPUT).success, true);
});

// Point 5: kulcstartojelszo is in neither xmlszamla.xsd nor xmlszamlast.xsd.
test("kulcstartojelszo: not a tool parameter, and never in the request XML", () => {
  const parsed = createInvoiceSchema.parse({ ...INVOICE_INPUT, kulcstartojelszo: "titok" });
  assert.equal("kulcstartojelszo" in parsed, false);
  const rev = reverseInvoiceSchema.parse({ szamlaszam: "E-1", keltDatum: "2026-01-01", teljesitesDatum: "2026-01-01", kulcstartojelszo: "titok" });
  assert.equal("kulcstartojelszo" in rev, false);
  const inv = buildCreateInvoiceXml({ szamlaagentkulcs: "k" }, { keltDatum: "2026-01-01", teljesitesDatum: "2026-01-01", fizetesiHataridoDatum: "2026-01-08", fizmod: "x" }, {}, { nev: "V", irsz: "1", telepules: "T", cim: "C" }, [ITEM]);
  assert.doesNotMatch(inv, /kulcstartojelszo/);
  assert.doesNotMatch(buildReverseInvoiceXml({ szamlaagentkulcs: "k", szamlaszam: "E-1", keltDatum: "2026-01-01", teljesitesDatum: "2026-01-01" }), /kulcstartojelszo/);
});

// Point 6: additiv=false replaces earlier credit entries, so the default keeps them.
test("register_payment: additiv defaults to true, an explicit false is still sent", () => {
  const p = { szamlaagentkulcs: "k", szamlaszam: "E-1", payments: [{ datum: "2026-01-01", jogcim: "átutalás", osszeg: 100 }] };
  assert.match(buildRegisterPaymentXml(p), /<additiv>true<\/additiv>/);
  assert.match(buildRegisterPaymentXml({ ...p, additiv: false }), /<additiv>false<\/additiv>/);
});

// Point 7: a receipt reports its error only in the body.
const RECEIPT_ERROR =
  '<?xml version="1.0" encoding="UTF-8"?><xmlnyugtavalasz xmlns="http://www.szamlazz.hu/xmlnyugtavalasz"><sikeres>false</sikeres><hibakod>338</hibakod><hibauzenet>A hívásazonosító már létezik.</hibauzenet></xmlnyugtavalasz>';

test("create_receipt: a body-only error comes back with its code and message", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch(RECEIPT_ERROR);
  const out = JSON.parse(await createReceipt({
    elotag: "NYGTA-", fizmod: "készpénz",
    tetelek: [{ megnevezes: "T", mennyiseg: 1, mennyisegiEgyseg: "db", nettoEgysegar: 100, netto: 100, afakulcs: "27", afa: 27, brutto: 127 }],
  }));
  assert.equal(out.success, false);
  assert.equal(out.hibakod, "338");
  assert.equal(out.hibauzenet, "A hívásazonosító már létezik.");
});

test("reverse_receipt: a body-only error comes back with its code and message", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch(RECEIPT_ERROR);
  const out = JSON.parse(await reverseReceipt({ nyugtaszam: "NYGTA-1" }));
  assert.equal(out.success, false);
  assert.equal(out.hibakod, "338");
});

test("create_invoice: a body-only error (valaszVerzio 2, no header) comes back with its code", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch('<?xml version="1.0" encoding="UTF-8"?><xmlszamlavalasz><sikeres>false</sikeres><hibakod>57</hibakod><hibauzenet>XML hiba</hibauzenet></xmlszamlavalasz>');
  const out = JSON.parse(await createInvoice(INVOICE_INPUT));
  assert.equal(out.success, false);
  assert.equal(out.hibakod, "57");
  assert.equal(out.hibauzenet, "XML hiba");
});

test("a successful answer carries no hibakod", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch('<?xml version="1.0" encoding="UTF-8"?><xmlnyugtavalasz><sikeres>true</sikeres><hibakod>0</hibakod></xmlnyugtavalasz>');
  const out = JSON.parse(await reverseReceipt({ nyugtaszam: "NYGTA-1" }));
  assert.equal(out.success, true);
  assert.equal("hibakod" in out, false);
});

// Point 8: digit-only fields stay strings.
test("get_invoice_data: digit-only fields keep their leading zeros and digits", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch('<?xml version="1.0" encoding="UTF-8"?><szamla><vevo><irsz>0123</irsz><telefonszam>06301234567</telefonszam></vevo><alap><rendelesSzam>000123</rendelesSzam></alap><szallito><bank><bankszamlaszam>117730161111111100000000</bankszamlaszam></bank></szallito></szamla>');
  const out = JSON.parse(await getInvoiceData({ szamlaszam: "E-1" }));
  assert.equal(out.data.szamla.vevo.irsz, "0123");
  assert.equal(out.data.szamla.vevo.telefonszam, "06301234567");
  assert.equal(out.data.szamla.alap.rendelesSzam, "000123");
  assert.equal(out.data.szamla.szallito.bank.bankszamlaszam, "117730161111111100000000");
});

// Point 1: xmlnyugtavalasz carries the receipt PDF in <nyugtaPdf>, a direct child of the root.
const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");

test("get_receipt: the PDF in <nyugtaPdf> comes back, and the base64 is not left in data", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch(`<?xml version="1.0" encoding="UTF-8"?><xmlnyugtavalasz><sikeres>true</sikeres><nyugtaPdf>${PDF.toString("base64")}</nyugtaPdf><nyugta><alap><nyugtaszam>NYGTA-1</nyugtaszam></alap></nyugta></xmlnyugtavalasz>`);
  const out = JSON.parse(await getReceipt({ nyugtaszam: "NYGTA-1" }));
  assert.equal(out.success, true);
  assert.deepEqual(Buffer.from(out.pdfBase64, "base64"), PDF);
  assert.doesNotMatch(JSON.stringify(out.data), /nyugtaPdf/);
});

test("create_receipt: with pdfLetoltes the <nyugtaPdf> PDF comes back", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch(`<?xml version="1.0" encoding="UTF-8"?><xmlnyugtavalasz><sikeres>true</sikeres><nyugtaPdf>${PDF.toString("base64")}</nyugtaPdf><nyugta><alap><nyugtaszam>NYGTA-2</nyugtaszam></alap></nyugta></xmlnyugtavalasz>`);
  const out = JSON.parse(await createReceipt({
    elotag: "NYGTA-", fizmod: "készpénz", pdfLetoltes: true,
    tetelek: [{ megnevezes: "T", mennyiseg: 1, mennyisegiEgyseg: "db", nettoEgysegar: 100, netto: 100, afakulcs: "27", afa: 27, brutto: 127 }],
  }));
  assert.equal(out.nyugtaszam, "NYGTA-2");
  assert.deepEqual(Buffer.from(out.pdfBase64, "base64"), PDF);
});

// Point 2: xmlnyugtasend.xsd names the block <emailKuldes>, children email, emailReplyto, emailTargy, emailSzoveg.
test("send_receipt: the e-mail block is <emailKuldes>, in the schema's order", () => {
  const xml = buildSendReceiptXml({ szamlaagentkulcs: "k", nyugtaszam: "NYGTA-1", email: "a@pelda.hu", emailReplyto: "b@pelda.hu", emailTargy: "Nyugta", emailSzoveg: "Szia" });
  assert.doesNotMatch(xml, /emailBeallitasok/);
  const m = xml.match(/<emailKuldes>([\s\S]*?)<\/emailKuldes>/);
  assert.ok(m, xml);
  const order = ["<email>", "<emailReplyto>", "<emailTargy>", "<emailSzoveg>"].map((t) => m[1].indexOf(t));
  assert.ok(order.every((i, n) => i >= 0 && (n === 0 || i > order[n - 1])), m[1]);
  assert.match(m[1], /<emailTargy>Nyugta<\/emailTargy>/);
});

test("send_receipt: without the optional fields only <email> is in the block", () => {
  const m = buildSendReceiptXml({ szamlaagentkulcs: "k", nyugtaszam: "NYGTA-1", email: "a@pelda.hu" }).match(/<emailKuldes>([\s\S]*?)<\/emailKuldes>/);
  assert.ok(m);
  assert.equal(m[1].trim(), "<email>a@pelda.hu</email>");
});

// Point 3. Source: docs.szamlazz.hu/hu/agent/generating_invoice/xml ("Lehetséges értékek az adoalany mezőhöz")
// and vevoTipus of xmlszamla.xsd (sha256 335bad5a...55c9e2, 17148 bytes, fetched 2026-12-19).
const VEVO_SEQUENCE = ["nev", "orszag", "irsz", "telepules", "cim", "email", "sendEmail", "adoalany", "adoszam", "csoportazonosito",
  "adoszamEU", "postazasiNev", "postazasiOrszag", "postazasiIrsz", "postazasiTelepules", "postazasiCim", "vevoFokonyv", "azonosito",
  "alairoNeve", "telefonszam", "megjegyzes"];

test("create_invoice: the adoalany description gives the documented meaning of each value", () => {
  const d = createInvoiceSchema.shape.vevoAdpipoalany.description ?? "";
  for (const part of ["7 = a vállalkozás az EU-n kívül található", "6 = a vállalkozás az EU-ban található",
    "1 = rendelkezik magyar adószámmal", "0 = nem tudjuk, rendelkezik-e adószámmal", "-1 = nincs adószám"]) {
    assert.ok(d.includes(part), `${part} | ${d}`);
  }
  assert.doesNotMatch(d, /nem mag\.személy/);
});

// Dani 6426323886 (1): the value goes to NAV on an invoice that cannot be withdrawn, so only the documented values pass
test("create_invoice: adoalany takes the documented values only, and may be omitted", () => {
  for (const v of [7, 6, 1, 0, -1]) {
    assert.equal(createInvoiceSchema.safeParse({ ...INVOICE_INPUT, vevoAdpipoalany: v }).success, true, String(v));
  }
  for (const v of [2, 5, 8, -2, 1.5, "7", null]) {
    assert.equal(createInvoiceSchema.safeParse({ ...INVOICE_INPUT, vevoAdpipoalany: v }).success, false, String(v));
  }
  assert.equal(createInvoiceSchema.safeParse(INVOICE_INPUT).success, true);
});

test("the buyer block follows the vevoTipus sequence, orszag and adoszamEU included", () => {
  const xml = buildCreateInvoiceXml({ szamlaagentkulcs: "k" }, { keltDatum: "2026-01-01", teljesitesDatum: "2026-01-01", fizetesiHataridoDatum: "2026-01-08", fizmod: "x" }, {},
    { nev: "V", orszag: "Németország", irsz: "10115", telepules: "Berlin", cim: "C", email: "a@pelda.hu", sendEmail: false, adpipipoalany: 6,
      adoszam: "12345678-1-42", adoszamEU: "DE123456789", postazasiNev: "P", postazasiIrsz: "1", postazasiTelepules: "T", postazasiCim: "C", telefonszam: "0630", megjegyzes: "M" },
    [ITEM]);
  const block = xml.match(/<vevo>([\s\S]*?)<\/vevo>/)![1];
  const names = [...block.matchAll(/<([A-Za-z]+)>/g)].map((m) => m[1]);
  assert.ok(["orszag", "adoszam", "adoszamEU"].every((n) => names.includes(n)), names.join(","));
  const pos = names.map((n) => VEVO_SEQUENCE.indexOf(n));
  assert.ok(pos.every((p, i) => p >= 0 && (i === 0 || p > pos[i - 1])), names.join(","));
});

test("create_invoice: vevoOrszag and vevoAdoszamEU reach the request XML", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  let sent = "";
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const form = init?.body as FormData;
    sent = await (form.get("action-xmlagentxmlfile") as Blob).text();
    return new Response(new Uint8Array(Buffer.from("<xmlszamlavalasz><sikeres>true</sikeres></xmlszamlavalasz>")), { status: 200, headers: { "content-type": "application/octet-stream" } });
  }) as typeof fetch;
  await createInvoice({ ...INVOICE_INPUT, vevoOrszag: "Németország", vevoAdoszamEU: "DE123456789", vevoAdpipoalany: 6 });
  assert.match(sent, /<orszag>Németország<\/orszag>/);
  assert.match(sent, /<adoszamEU>DE123456789<\/adoszamEU>/);
  assert.match(sent, /<adoalany>6<\/adoalany>/);
});
