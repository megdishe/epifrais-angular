import test from "node:test";
import assert from "node:assert/strict";
import { openDB } from "./sqlite.mjs";
import { api } from "./api.mjs";
test("Deux comptes, isolation des justificatifs, contrôles TVA et suppression du compte", async () => {
  const env = { DB: openDB(":memory:") },
    origin = "https://test.example";
  const invoke = (path, method = "GET", body, cookie = "") =>
    api(
      new Request(origin + "/api/" + path, {
        method,
        headers: { origin, cookie, "content-type": "application/json" },
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      }),
      env,
    );
  const account = async (login) => {
    const r = await invoke("register", "POST", {
      login,
      name: login,
      password: "MotDePasseTestLong",
    });
    assert.equal(r.status, 200);
    return r.headers.get("set-cookie").split(";")[0];
  };
  const a = await account("alpha"),
    b = await account("bravo"),
    id = crypto.randomUUID();
  const item = {
    merchant: "Café de test",
    day: "2026-11-30",
    category: "Restauration",
    gross: 1200,
    vat: 200,
    memo: "Déjeuner",
    images: ["data:image/jpeg;base64,/9j/2Q=="],
  };
  assert.equal((await invoke("expenses/" + id, "PUT", item, a)).status, 200);
  assert.equal(
    (await (await invoke("expenses", "GET", null, a)).json())[0].gross,
    1200,
  );
  assert.equal((await invoke("expenses/" + id, "GET", null, b)).status, 404);
  assert.equal((await invoke("expenses/" + id, "PUT", item, b)).status, 404);
  assert.deepEqual(await (await invoke("expenses", "GET", null, b)).json(), []);
  assert.equal(
    (await invoke("expenses/" + id, "PUT", { ...item, vat: 1300 }, a)).status,
    400,
  );
  assert.equal(
    (await invoke("account", "DELETE", { password: "MotDePasseTestLong" }, a))
      .status,
    200,
  );
  assert.equal(
    (await env.DB.prepare("SELECT count(*) AS n FROM receipts").bind().first())
      .n,
    0,
  );
  assert.equal((await invoke("expenses", "GET", null, a)).status, 401);
});
