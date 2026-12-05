import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/ledger.ts"], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
const mod = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

test("euros formate en français", () => {
  assert.match(mod.euros(1234), /12,34/);
});
test("cents convertit un montant saisi", () => {
  assert.equal(mod.cents("12,34"), 1234);
});
test("categories non vides", () => {
  assert.ok(Object.keys(mod.cats).length > 0 || mod.cats.length > 0);
});
