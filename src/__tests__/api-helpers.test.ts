import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { failingFetch, mockFetch, restoreFetch, PDF } from "./fetch-mock.js";
import {
  sendAgentRequest, extractPdfFromXml, extractField, isSuccessResponse, extractBodyError, extractMetadata,
  sanitizeError, sanitizeResponseXml, SzamlazzResponse,
} from "../api.js";

afterEach(restoreFetch);

function response(parsedXml?: Record<string, unknown>, extra: Partial<SzamlazzResponse> = {}): SzamlazzResponse {
  return { headers: {}, body: Buffer.alloc(0), contentType: "", isXml: !!parsedXml, isPdf: false, parsedXml, ...extra };
}

test("sendAgentRequest: a network failure is a connection error, without the raw stack", async () => {
  failingFetch(new TypeError("fetch failed"));
  await assert.rejects(sendAgentRequest("action-x", "<x/>"), { message: "Számlázz.hu API kapcsolódási hiba: fetch failed" });
});

test("sendAgentRequest: an aborted request is a timeout error", async () => {
  failingFetch(new DOMException("This operation was aborted", "AbortError"));
  await assert.rejects(sendAgentRequest("action-x", "<x/>"), /időtúllépés \(30s\)/);
});

test("sendAgentRequest: the XML goes as a multipart file named after the action", async () => {
  const calls = mockFetch({ body: "<a/>" });
  await sendAgentRequest("action-szamla_agent_pdf", "<xmlszamlapdf>árvíztűrő</xmlszamlapdf>");
  assert.deepEqual(calls, [{ url: "https://www.szamlazz.hu/szamla/", field: "action-szamla_agent_pdf", xml: "<xmlszamlapdf>árvíztűrő</xmlszamlapdf>" }]);
});

test("sendAgentRequest: only the szlahu_ headers are kept, URL-decoded", async () => {
  mockFetch({ body: PDF, headers: { szlahu_szamlaszam: "E-1", szlahu_vevoifiokurl: encodeURIComponent("https://example.com/a?b=c"), "x-other": "1" } });
  const r = await sendAgentRequest("action-x", "<x/>");
  assert.deepEqual(r.headers, { szlahu_szamlaszam: "E-1", szlahu_vevoifiokurl: "https://example.com/a?b=c" });
});

test("sendAgentRequest: an [ERR] text answer is kept as text", async () => {
  mockFetch({ body: "[ERR] hibás kérés", contentType: "text/plain" });
  const r = await sendAgentRequest("action-x", "<x/>");
  assert.deepEqual(r.parsedXml, { textResponse: "[ERR] hibás kérés" });
  assert.equal(isSuccessResponse(r), false);
});

test("extractPdfFromXml: <pdf> or <nyugtaPdf> at any depth; none gives null", () => {
  const b64 = PDF.toString("base64");
  assert.deepEqual(extractPdfFromXml({ a: { b: { pdf: b64 } } }), PDF);
  assert.deepEqual(extractPdfFromXml({ x: { nyugtaPdf: b64 } }), PDF);
  assert.equal(extractPdfFromXml({ a: { pdf: "" } }), null);
  assert.equal(extractPdfFromXml({ a: 1 }), null);
});

test("extractField: the first match at any depth; a missing field is undefined", () => {
  assert.equal(extractField({ a: { b: { c: "x" } } }, "c"), "x");
  assert.equal(extractField({ a: { b: "0" } }, "b"), "0");
  assert.equal(extractField({ a: {} }, "b"), undefined);
});

test("isSuccessResponse: a PDF, sikeres=true, or a DONE text answer", () => {
  assert.equal(isSuccessResponse(response(undefined, { isPdf: true })), true);
  assert.equal(isSuccessResponse(response({ v: { sikeres: "true" } })), true);
  assert.equal(isSuccessResponse(response({ v: { sikeres: true } })), true);
  assert.equal(isSuccessResponse(response({ textResponse: "xmlagentresponse=DONE;E-1" })), true);
  assert.equal(isSuccessResponse(response({ v: { sikeres: "false" } })), false);
  assert.equal(isSuccessResponse(response({ v: {} })), false);
  assert.equal(isSuccessResponse(response()), false);
});

test("extractBodyError: code and message of a failed answer only; empty fields are left out", () => {
  assert.deepEqual(extractBodyError(response({ v: { sikeres: "false", hibakod: "12", hibauzenet: "Hiba" } })), { hibakod: "12", hibauzenet: "Hiba" });
  assert.deepEqual(extractBodyError(response({ v: { sikeres: "false", hibakod: "12", hibauzenet: "" } })), { hibakod: "12" });
  assert.deepEqual(extractBodyError(response({ v: { sikeres: "true", hibakod: "0" } })), {});
  assert.deepEqual(extractBodyError(response()), {});
});

test("extractMetadata: the headers win, the XML body fills in what they lack", () => {
  const r = response(
    { v: { szamlaszam: "XML-1", szamlanetto: "900", szamlabrutto: "1143" } },
    { headers: { szlahu_szamlaszam: "H-1", szlahu_vevoifiokurl: "https://example.com/v" } }
  );
  assert.deepEqual(extractMetadata(r), { szamlaszam: "H-1", netto: "900", brutto: "1143", vevoifiokurl: "https://example.com/v" });
  assert.deepEqual(extractMetadata(response()), {});
});

test("sanitizeError: API-key-shaped UUIDs are redacted, whatever the case", () => {
  const msg = sanitizeError(new Error("kulcs: AAAAAAAA-bbbb-1111-cccc-222222222222, újra"));
  assert.equal(msg, "kulcs: [API_KEY_REDACTED], újra");
  assert.equal(sanitizeError("sima szöveg"), "sima szöveg");
});

test("sanitizeResponseXml: PDFs and credentials are removed at any depth, the input is left as is", () => {
  const input = { a: { pdf: "x", nyugtaPdf: "y", szamlaagentkulcs: "k", felhasznalo: "u", jelszo: "p", kulcstartojelszo: "kp", keep: "1", deeper: [{ jelszo: "p2", ok: true }] } };
  const out = sanitizeResponseXml(input);
  assert.deepEqual(out, { a: { keep: "1", deeper: [{ ok: true }] } });
  assert.equal(input.a.pdf, "x");
});
