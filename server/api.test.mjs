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

test("Annonce réservée aux visiteurs et comptes gratuits après activation", async () => {
  const env = { DB:openDB(':memory:'), ADSENSE_CLIENT:'ca-pub-1234567890123456', ADSENSE_SLOT:'1234567890' };
  const origin='https://test.example';
  const ad=async(cookie='') => (await api(new Request(origin+'/api/public-ad',{headers:{cookie}}),env)).json();
  assert.equal((await ad()).placement,null);
  env.ADSENSE_READY='yes';
  assert.equal((await ad()).placement.slot,env.ADSENSE_SLOT);
  const register=await api(new Request(origin+'/api/register',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({name:'Tester',login:'tester',password:'MotDePasseTestLong'})}),env);
  assert.equal(register.status,200);
  const session=register.headers.get('set-cookie').split(';')[0];
  assert.equal((await ad(session)).placement.client,env.ADSENSE_CLIENT);
  await env.DB.prepare('UPDATE users SET paid_until=? WHERE login=?').bind(Math.floor(Date.now()/1000)+3600,'tester').run();
  assert.equal((await ad(session)).placement,null);
});
