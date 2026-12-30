import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// The built server, started the way an MCP client starts it (node dist/index.js over stdio),
// on the Node that runs the tests. No tool call here reaches the Számlázz.hu API.
const SERVER = join(__dirname, "..", "index.js");
const homes: string[] = [];
after(() => homes.forEach((h) => rmSync(h, { recursive: true, force: true })));

async function start(env: Record<string, string>): Promise<{ client: Client; home: string }> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "szamlazz-mcp-server-")));
  homes.push(home);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--throw-deprecation", SERVER],
    // The SDK adds the usual inherited variables (PATH, and on Windows SystemRoot etc.) to this env.
    env: { HOME: home, USERPROFILE: home, ...env },
    stderr: "pipe",
  });
  const client = new Client({ name: "szamlazz-mcp-test", version: "0.0.0" });
  await client.connect(transport);
  return { client, home };
}

function text(res: Awaited<ReturnType<Client["callTool"]>>): unknown {
  const content = res.content as { type: string; text: string }[];
  return JSON.parse(content[0].text);
}

const TOOLS = [
  "list_companies", "add_company", "remove_company", "set_default_company", "set_pdf_output_dir",
  "create_invoice", "reverse_invoice", "get_invoice_pdf", "get_invoice_data", "register_payment", "delete_proforma",
  "create_receipt", "reverse_receipt", "get_receipt", "send_receipt",
];

test("the server starts, reports its name and version, and lists every tool", async () => {
  const { client } = await start({});
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, "..", "..", "package.json"), "utf-8")) as { version: string };
    assert.deepEqual({ name: client.getServerVersion()?.name, version: client.getServerVersion()?.version }, { name: "szamlazz-hu", version: pkg.version });
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [...TOOLS].sort());
    for (const t of tools) {
      assert.ok(t.description, `${t.name} has a description`);
      assert.equal(t.inputSchema.type, "object", t.name);
    }
    const create = tools.find((t) => t.name === "create_invoice")!;
    assert.deepEqual(
      [...(create.inputSchema.required ?? [])].sort(),
      ["fizetesiHataridoDatum", "fizmod", "keltDatum", "teljesitesDatum", "tetelek", "vevoCim", "vevoIrsz", "vevoNev", "vevoTelepules"]
    );
  } finally {
    await client.close();
  }
});

test("local mode: the env variables set up the first company in ~/.szamlazz-mcp", async () => {
  const { client, home } = await start({ SZAMLAZZ_API_KEY: "kulcs-1", SZAMLAZZ_COMPANY_NAME: "Árvíztűrő Kft." });
  try {
    const list = text(await client.callTool({ name: "list_companies", arguments: {} })) as { companies: unknown[]; defaultCompany: string };
    assert.deepEqual(list.companies, [{ id: "arvizturo-kft", name: "Árvíztűrő Kft.", isDefault: true }]);
    const stored = JSON.parse(readFileSync(join(home, ".szamlazz-mcp", "companies.json"), "utf-8"));
    assert.equal(stored.companies["arvizturo-kft"].apiKey, "kulcs-1");

    const added = text(await client.callTool({ name: "add_company", arguments: { id: "masik", name: "Másik Bt.", apiKey: "kulcs-2" } })) as { isDefault: boolean };
    assert.equal(added.isDefault, false);
  } finally {
    await client.close();
  }
});

test("hosted mode: the company lives in memory, nothing is written to disk", async () => {
  const { client, home } = await start({ SMITHERY_HOSTED: "1", SZAMLAZZ_API_KEY: "k", SZAMLAZZ_COMPANY_NAME: "Teszt", SZAMLAZZ_COMPANY_ID: "teszt-id" });
  try {
    const list = text(await client.callTool({ name: "list_companies", arguments: {} })) as { defaultCompany: string };
    assert.equal(list.defaultCompany, "teszt-id");
    assert.equal(existsSync(join(home, ".szamlazz-mcp")), false);
  } finally {
    await client.close();
  }
});

test("invalid tool input is rejected by the schema; a tool error comes back as isError", async () => {
  const { client } = await start({});
  try {
    const bad = await client.callTool({ name: "add_company", arguments: { id: "Nagybetű", name: "X", apiKey: "k" } });
    assert.equal(bad.isError, true);

    const noCompany = await client.callTool({ name: "get_invoice_pdf", arguments: { szamlaszam: "E-1" } });
    assert.equal(noCompany.isError, true);
    assert.match((text(noCompany) as { error: string }).error, /Nincs megadva cég/);
  } finally {
    await client.close();
  }
});
