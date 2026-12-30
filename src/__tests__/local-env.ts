// Imported first by the tests of the local (file-based) mode: HOME points to a fresh temporary
// directory, so the config and the PDFs land there and the real home directory is never touched.
// config.ts reads the home directory and the hosted flags when it is loaded, hence this side-effect import.
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

delete process.env.SMITHERY_HOSTED;
delete process.env.SMITHERY_SERVER_URL;
export const testHome = realpathSync(mkdtempSync(join(tmpdir(), "szamlazz-mcp-test-")));
process.env.HOME = testHome;
process.env.USERPROFILE = testHome;
