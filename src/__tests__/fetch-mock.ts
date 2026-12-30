// A fetch stand-in for the tests: no call leaves the process, and each request is recorded
// (the multipart field name tells which Agent action was called, the XML is what would be sent).
export interface RecordedRequest {
  url: string;
  field: string;
  xml: string;
}

export interface MockResponse {
  body?: Buffer | string;
  contentType?: string;
  headers?: Record<string, string>;
  status?: number;
}

const realFetch = globalThis.fetch;

export function restoreFetch(): void {
  globalThis.fetch = realFetch;
}

export function mockFetch(res: MockResponse = {}): RecordedRequest[] {
  const calls: RecordedRequest[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const fd = init?.body as FormData;
    const [field, file] = [...fd.entries()][0];
    calls.push({ url: String(url), field, xml: await (file as Blob).text() });
    const body = res.body ?? "";
    return new Response(new Uint8Array(typeof body === "string" ? Buffer.from(body, "utf-8") : body), {
      status: res.status ?? 200,
      headers: { "content-type": res.contentType ?? "application/octet-stream", ...res.headers },
    });
  }) as typeof fetch;
  return calls;
}

export function failingFetch(err: unknown): void {
  globalThis.fetch = (async () => {
    throw err;
  }) as typeof fetch;
}

export const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from([0xe2, 0xe3, 0xcf, 0xd3]), Buffer.from("\n%%EOF\n")]);

export function okXml(inner = "", root = "xmlszamlavalasz"): string {
  return `<?xml version="1.0" encoding="UTF-8"?><${root}><sikeres>true</sikeres>${inner}</${root}>`;
}
