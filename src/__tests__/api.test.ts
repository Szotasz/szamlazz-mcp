import "./hosted-env.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { sendAgentRequest, detectBodyFormat } from "../api.js";
import { initHostedConfig } from "../config.js";
import { getInvoiceData } from "../tools/invoice.js";

// Synthetic samples, no live call: the fetch below never leaves the process.
const INVOICE_XML =
  '<?xml version="1.0" encoding="UTF-8"?>\n<szamla xmlns="http://www.szamlazz.hu/szamla"><alap><szamlaszam>E-TEST-2026-1</szamlaszam></alap></szamla>';
const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from([0xe2, 0xe3, 0xcf, 0xd3]), Buffer.from("\n%%EOF\n")]);

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function mockFetch(body: Buffer | string, contentType: string): void {
  globalThis.fetch = (async () =>
    new Response(new Uint8Array(typeof body === "string" ? Buffer.from(body, "utf-8") : body), {
      status: 200,
      headers: { "content-type": contentType },
    })) as typeof fetch;
}

test("octet-stream with an XML body: read as XML, not as a PDF", async () => {
  mockFetch(INVOICE_XML, "application/octet-stream");
  const r = await sendAgentRequest("action-szamla_agent_xml", "<x/>");
  assert.equal(r.isXml, true);
  assert.equal(r.isPdf, false);
  assert.ok(r.parsedXml);
  assert.match(JSON.stringify(r.parsedXml), /E-TEST-2026-1/);
});

test("octet-stream with a PDF body: a PDF", async () => {
  mockFetch(PDF, "application/octet-stream");
  const r = await sendAgentRequest("action-szamla_agent_pdf", "<x/>");
  assert.equal(r.isPdf, true);
  assert.equal(r.isXml, false);
  assert.equal(r.parsedXml, undefined);
  assert.deepEqual(r.body, PDF);
});

test("a PDF Content-Type with an XML body: the body decides", async () => {
  mockFetch(INVOICE_XML, "application/pdf");
  const r = await sendAgentRequest("action-szamla_agent_pdf", "<x/>");
  assert.equal(r.isXml, true);
  assert.equal(r.isPdf, false);
});

test("XML after a UTF-8 BOM and leading whitespace: still XML, and parsed", async () => {
  mockFetch(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(" \r\n\t" + INVOICE_XML)]), "application/octet-stream");
  const r = await sendAgentRequest("action-szamla_agent_xml", "<x/>");
  assert.equal(r.isXml, true);
  assert.equal(r.isPdf, false);
  assert.match(JSON.stringify(r.parsedXml), /E-TEST-2026-1/);
});

test("the text answer (valaszVerzio 1) stays a text answer", async () => {
  mockFetch("xmlagentresponse=DONE;E-TEST-2026-1", "text/plain");
  const r = await sendAgentRequest("action-xmlagentxmlfile", "<x/>");
  assert.equal(r.isXml, true);
  assert.equal(r.isPdf, false);
  assert.deepEqual(r.parsedXml, { textResponse: "xmlagentresponse=DONE;E-TEST-2026-1" });
});

test("an empty body: neither XML nor PDF, nothing parsed", async () => {
  mockFetch("", "application/octet-stream");
  const r = await sendAgentRequest("action-szamla_agent_xml", "<x/>");
  assert.equal(r.isXml, false);
  assert.equal(r.isPdf, false);
  assert.equal(r.parsedXml, undefined);
});

test("a body that is neither XML nor PDF: a loud error, not a PDF", async () => {
  mockFetch(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]), "application/octet-stream");
  await assert.rejects(sendAgentRequest("action-szamla_agent_pdf", "<x/>"), /ismeretlen válaszformátum/);
});

test("a szlahu_error header wins over the body format", async () => {
  globalThis.fetch = (async () =>
    new Response(new Uint8Array([0x50, 0x4b]), {
      status: 200,
      headers: { "content-type": "application/octet-stream", szlahu_error_code: "57", szlahu_error: "XML hiba" },
    })) as typeof fetch;
  await assert.rejects(sendAgentRequest("action-szamla_agent_xml", "<x/>"), /kód: 57/);
});

test("detectBodyFormat: the first bytes decide, the Content-Type is the fallback", () => {
  assert.equal(detectBodyFormat(Buffer.from("%PDF-1.7"), "text/xml"), "pdf");
  assert.equal(detectBodyFormat(Buffer.from("<?xml?><a/>"), "application/octet-stream"), "xml");
  assert.equal(detectBodyFormat(Buffer.from("[ERR] valami"), "application/octet-stream"), "text");
  assert.equal(detectBodyFormat(Buffer.from("valami"), "text/plain"), "text");
  assert.equal(detectBodyFormat(Buffer.from("valami"), "application/octet-stream"), "unknown");
  assert.equal(detectBodyFormat(Buffer.from(" \n"), "application/octet-stream"), "empty");
  assert.equal(detectBodyFormat(Buffer.alloc(0), "application/pdf"), "empty");
});

test("get_invoice_data: octet-stream XML comes back as data, not empty", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch(INVOICE_XML, "application/octet-stream");
  const out = JSON.parse(await getInvoiceData({ szamlaszam: "E-TEST-2026-1" }));
  assert.equal(out.success, true);
  assert.match(JSON.stringify(out.data), /E-TEST-2026-1/);
});

test("get_invoice_data: an empty body is a loud error, not success with empty data", async () => {
  initHostedConfig("teszt", "Teszt Kft", "test-key");
  mockFetch("", "application/octet-stream");
  await assert.rejects(getInvoiceData({ szamlaszam: "E-TEST-2026-1" }), /nem jöttek meg/);
});
