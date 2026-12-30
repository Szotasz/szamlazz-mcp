import "./hosted-env.js";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mockFetch, restoreFetch, PDF, okXml } from "./fetch-mock.js";
import { initHostedConfig, isHosted } from "../config.js";
import { reverseInvoice, getInvoicePdf, getInvoiceData, registerPayment, deleteProforma, createInvoice } from "../tools/invoice.js";
import { reverseReceipt, sendReceipt, getReceipt, createReceipt } from "../tools/receipt.js";

const KEY = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

beforeEach(() => initHostedConfig("teszt", "Teszt Kft", KEY));
afterEach(restoreFetch);

test("hosted mode: the config stays in memory", () => {
  assert.equal(isHosted, true);
});

test("each tool calls its own Agent action, with the company's key", async () => {
  const cases: [string, () => Promise<string>][] = [
    ["action-szamla_agent_st", () => reverseInvoice({ szamlaszam: "E-1", keltDatum: "2026-01-02", teljesitesDatum: "2026-01-02" })],
    ["action-szamla_agent_pdf", () => getInvoicePdf({ szamlaszam: "E-1" })],
    ["action-szamla_agent_xml", () => getInvoiceData({ szamlaszam: "E-1" })],
    ["action-szamla_agent_kifiz", () => registerPayment({ szamlaszam: "E-1", payments: [{ datum: "2026-01-02", jogcim: "átutalás", osszeg: 1270 }] })],
    ["action-szamla_agent_dijbekero_torlese", () => deleteProforma({ szamlaszam: "D-1" })],
    ["action-szamla_agent_nyugta_storno", () => reverseReceipt({ nyugtaszam: "NY-1" })],
    ["action-szamla_agent_nyugta_get", () => getReceipt({ nyugtaszam: "NY-1" })],
    ["action-szamla_agent_nyugta_send", () => sendReceipt({ nyugtaszam: "NY-1", email: "vevo@example.com" })],
    ["action-szamla_agent_nyugta_create", () => createReceipt({ elotag: "NY", fizmod: "készpénz", tetelek: [{ megnevezes: "T", mennyiseg: 1, mennyisegiEgyseg: "db", nettoEgysegar: 100, netto: 100, afakulcs: "27", afa: 27, brutto: 127 }] })],
    ["action-xmlagentxmlfile", () => createInvoice({ keltDatum: "2026-01-01", teljesitesDatum: "2026-01-01", fizetesiHataridoDatum: "2026-01-08", fizmod: "átutalás", vevoNev: "V", vevoIrsz: "1111", vevoTelepules: "Budapest", vevoCim: "Fő utca 1.", tetelek: [{ megnevezes: "T", mennyiseg: 1, mennyisegiEgyseg: "db", nettoEgysegar: 1000, afakulcs: "27", nettoErtek: 1000, afaErtek: 270, bruttoErtek: 1270 }] })],
  ];
  for (const [action, run] of cases) {
    const calls = mockFetch({ body: okXml() });
    await run();
    assert.equal(calls.length, 1, action);
    assert.equal(calls[0].url, "https://www.szamlazz.hu/szamla/");
    assert.equal(calls[0].field, action);
    assert.match(calls[0].xml, new RegExp(`<szamlaagentkulcs>${KEY}</szamlaagentkulcs>`), action);
  }
});

test("an unknown company: an error before any request goes out", async () => {
  const calls = mockFetch({ body: okXml() });
  await assert.rejects(getInvoicePdf({ company: "nincs-ilyen", szamlaszam: "E-1" }), /"nincs-ilyen" cég nem található/);
  assert.equal(calls.length, 0);
});

test("reverse_invoice: the storno number, totals and the PDF (base64 in hosted mode) come back", async () => {
  const calls = mockFetch({
    body: okXml(`<szamlaszam>E-2026-2</szamlaszam><szamlanetto>-1000</szamlanetto><szamlabrutto>-1270</szamlabrutto><pdf>${PDF.toString("base64")}</pdf>`),
  });
  const out = JSON.parse(await reverseInvoice({ szamlaszam: "E-2026-1", keltDatum: "2026-01-02", teljesitesDatum: "2026-01-02" }));
  assert.deepEqual(out, { success: true, sztornoSzamlaszam: "E-2026-2", netto: "-1000", brutto: "-1270", pdfBase64: PDF.toString("base64") });
  assert.match(calls[0].xml, /<szamlaszam>E-2026-1<\/szamlaszam>/);
  assert.match(calls[0].xml, /<tipus>SS<\/tipus>/);
  assert.match(calls[0].xml, /<eszamla>true<\/eszamla>/);
});

test("reverse_invoice: an error header becomes a thrown error with its code", async () => {
  mockFetch({ body: "", headers: { szlahu_error_code: "7", szlahu_error: encodeURIComponent("Nem létező számla") } });
  await assert.rejects(
    reverseInvoice({ szamlaszam: "E-X", keltDatum: "2026-01-02", teljesitesDatum: "2026-01-02" }),
    /Számlázz\.hu hiba \(kód: 7\): Nem létező számla/
  );
});

test("get_invoice_pdf: a raw PDF answer comes back as base64, with the totals from the headers", async () => {
  mockFetch({ body: PDF, contentType: "application/pdf", headers: { szlahu_szamlaszam: "E-1", szlahu_nettovegosszeg: "1000", szlahu_bruttovegosszeg: "1270" } });
  const out = JSON.parse(await getInvoicePdf({ szamlaszam: "E-1" }));
  assert.equal(out.success, true);
  assert.equal(out.szamlaszam, "E-1");
  assert.equal(out.netto, "1000");
  assert.equal(out.brutto, "1270");
  assert.deepEqual(Buffer.from(out.pdfBase64, "base64"), PDF);
  assert.equal(out.message, "PDF base64 kódolva visszaadva");
});

test("get_invoice_pdf: a PDF inside an XML answer (valaszVerzio 2) is found too", async () => {
  mockFetch({ body: okXml(`<szamlaszam>E-1</szamlaszam><pdf>${PDF.toString("base64")}</pdf>`) });
  const out = JSON.parse(await getInvoicePdf({ szamlaszam: "E-1" }));
  assert.deepEqual(Buffer.from(out.pdfBase64, "base64"), PDF);
});

test("get_invoice_pdf: a failed XML answer gives no PDF and says so", async () => {
  mockFetch({ body: '<?xml version="1.0"?><xmlszamlavalasz><sikeres>false</sikeres><hibakod>335</hibakod><hibauzenet>Nincs ilyen számla</hibauzenet></xmlszamlavalasz>' });
  const out = JSON.parse(await getInvoicePdf({ szamlaszam: "E-X" }));
  assert.equal(out.success, false);
  assert.equal(out.hibakod, "335");
  assert.equal(out.hibauzenet, "Nincs ilyen számla");
  assert.equal(out.szamlaszam, "E-X");
  assert.equal(out.pdfBase64, undefined);
  assert.equal(out.message, "PDF mentés sikertelen");
});

test("get_invoice_data: neither invoice nor order number is an error, and nothing is sent", async () => {
  const calls = mockFetch({ body: okXml() });
  assert.match(JSON.parse(await getInvoiceData({})).error, /kötelező/);
  assert.equal(calls.length, 0);
});

test("get_invoice_data: by order number with the PDF; the data has no base64 and no key", async () => {
  const calls = mockFetch({
    body: `<?xml version="1.0"?><szamla><beallitasok><szamlaagentkulcs>${KEY}</szamlaagentkulcs></beallitasok><alap><szamlaszam>E-5</szamlaszam></alap><pdf>${PDF.toString("base64")}</pdf></szamla>`,
  });
  const raw = await getInvoiceData({ rendelesSzam: "R-77", pdf: true });
  assert.match(calls[0].xml, /<rendelesSzam>R-77<\/rendelesSzam>/);
  assert.match(calls[0].xml, /<pdf>true<\/pdf>/);
  assert.doesNotMatch(calls[0].xml, /<szamlaszam>/);
  const out = JSON.parse(raw);
  assert.deepEqual(Buffer.from(out.pdfBase64, "base64"), PDF);
  assert.equal(out.data.szamla.alap.szamlaszam, "E-5");
  assert.equal(out.data.szamla.pdf, undefined);
  assert.doesNotMatch(JSON.stringify(out.data), new RegExp(KEY));
});

test("register_payment: each entry becomes a <kifizetes>, the answer has the totals", async () => {
  const calls = mockFetch({ body: "", contentType: "text/plain", headers: { szlahu_szamlaszam: "E-1", szlahu_nettovegosszeg: "1000", szlahu_bruttovegosszeg: "1270" } });
  // An empty body with headers only: the Agent's answer to a successful kifiz call with valaszVerzio 1.
  const out = JSON.parse(
    await registerPayment({
      szamlaszam: "E-1",
      payments: [
        { datum: "2026-01-02", jogcim: "átutalás", osszeg: 1000 },
        { datum: "2026-01-03", jogcim: "készpénz", osszeg: 270 },
      ],
    })
  );
  assert.equal((calls[0].xml.match(/<kifizetes>/g) ?? []).length, 2);
  assert.match(calls[0].xml, /<jogcim>készpénz<\/jogcim>\s*<osszeg>270<\/osszeg>/);
  assert.equal(out.szamlaszam, "E-1");
  assert.equal(out.brutto, "1270");
});

test("delete_proforma: neither number is an error, and nothing is sent", async () => {
  const calls = mockFetch({ body: okXml() });
  assert.match(JSON.parse(await deleteProforma({})).error, /kötelező/);
  assert.equal(calls.length, 0);
});

test("delete_proforma: by order number, success and failure messages", async () => {
  let calls = mockFetch({ body: okXml("", "xmlszamladbkdelvalasz") });
  let out = JSON.parse(await deleteProforma({ rendelesszam: "R-1" }));
  assert.match(calls[0].xml, /<rendelesszam>R-1<\/rendelesszam>/);
  assert.equal(out.success, true);
  assert.equal(out.message, "Díjbekérő sikeresen törölve.");

  calls = mockFetch({ body: '<?xml version="1.0"?><xmlszamladbkdelvalasz><sikeres>false</sikeres><hibakod>1</hibakod></xmlszamladbkdelvalasz>' });
  out = JSON.parse(await deleteProforma({ szamlaszam: "D-1" }));
  assert.equal(out.success, false);
  assert.equal(out.hibakod, "1");
  assert.equal(out.message, "Díjbekérő törlése sikertelen.");
});

test("reverse_receipt: with pdfLetoltes the storno PDF comes back", async () => {
  const calls = mockFetch({ body: okXml(`<nyugtaPdf>${PDF.toString("base64")}</nyugtaPdf>`, "xmlnyugtavalasz") });
  const out = JSON.parse(await reverseReceipt({ nyugtaszam: "NY-1", pdfLetoltes: true }));
  assert.match(calls[0].xml, /<pdfLetoltes>true<\/pdfLetoltes>/);
  assert.equal(out.success, true);
  assert.equal(out.message, "Nyugta sikeresen sztornózva.");
  assert.deepEqual(Buffer.from(out.pdfBase64, "base64"), PDF);
});

test("reverse_receipt: without pdfLetoltes no PDF is returned, even if one is sent", async () => {
  mockFetch({ body: okXml(`<nyugtaPdf>${PDF.toString("base64")}</nyugtaPdf>`, "xmlnyugtavalasz") });
  const out = JSON.parse(await reverseReceipt({ nyugtaszam: "NY-1" }));
  assert.equal(out.pdfBase64, undefined);
});

test("send_receipt: success names the receipt and the address; failure says it failed", async () => {
  mockFetch({ body: okXml("", "xmlnyugtasendvalasz") });
  let out = JSON.parse(await sendReceipt({ nyugtaszam: "NY-1", email: "vevo@example.com" }));
  assert.equal(out.message, "Nyugta (NY-1) sikeresen elküldve: vevo@example.com");

  mockFetch({ body: '<?xml version="1.0"?><xmlnyugtasendvalasz><sikeres>false</sikeres><hibakod>99</hibakod></xmlnyugtasendvalasz>' });
  out = JSON.parse(await sendReceipt({ nyugtaszam: "NY-1", email: "vevo@example.com" }));
  assert.equal(out.success, false);
  assert.equal(out.message, "Nyugta kiküldés sikertelen.");
});

test("create_receipt: payments go in a <kifizetesek> block, only when given", async () => {
  const item = { megnevezes: "T", mennyiseg: 1, mennyisegiEgyseg: "db", nettoEgysegar: 100, netto: 100, afakulcs: "27", afa: 27, brutto: 127 };
  let calls = mockFetch({ body: okXml("<nyugta><alap><nyugtaszam>NY-9</nyugtaszam></alap></nyugta>", "xmlnyugtavalasz") });
  const out = JSON.parse(await createReceipt({ elotag: "NY", fizmod: "készpénz", tetelek: [item], kifizetesek: [{ fizetoeszkoz: "bankkártya", osszeg: 127 }] }));
  assert.equal(out.nyugtaszam, "NY-9");
  assert.match(calls[0].xml, /<kifizetesek>\s*<kifizetes>\s*<fizetoeszkoz>bankkártya<\/fizetoeszkoz>\s*<osszeg>127<\/osszeg>/);

  calls = mockFetch({ body: okXml("", "xmlnyugtavalasz") });
  await createReceipt({ elotag: "NY", fizmod: "készpénz", tetelek: [item] });
  assert.doesNotMatch(calls[0].xml, /kifizetes/);
});
