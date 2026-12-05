import test from "node:test";
import assert from "node:assert/strict";
import { KEY, VERSION, DURATION_MS, parse, serialize, expiryCookies } from "../public/consent-core.js";

const NOW = Date.UTC(2026, 11, 5);

test("Un choix enregistré dure six mois puis redevient inconnu", () => {
  assert.equal(DURATION_MS, 180 * 86400000);
  assert.deepEqual(parse(serialize(true, NOW), NOW + 1000), { ads: true, until: NOW + DURATION_MS });
  assert.deepEqual(parse(serialize(false, NOW), NOW + DURATION_MS - 1), { ads: false, until: NOW + DURATION_MS });
  assert.equal(parse(serialize(true, NOW), NOW + DURATION_MS), null); // expiré : on redemande
});

test("Aucun consentement par défaut : valeur absente, illisible ou falsifiée => null", () => {
  for (const raw of [null, undefined, "", "pas du json", "{}", "null", JSON.stringify({ v: VERSION, ads: "oui", until: NOW + 1e9 }),
    JSON.stringify({ v: 99, ads: true, until: NOW + 1e9 }), JSON.stringify({ v: VERSION, ads: true }), JSON.stringify({ v: VERSION, ads: true, until: "demain" })])
    assert.equal(parse(raw, NOW), null, String(raw));
});

test("serialize n'accorde le consentement que pour le booléen true", () => {
  for (const v of [undefined, null, "true", 1, "yes"]) assert.equal(JSON.parse(serialize(v, NOW)).ads, false);
  assert.equal(JSON.parse(serialize(true, NOW)).ads, true);
});

test("Retrait : les cookies publicitaires sont expirés sur le domaine et ses domaines parents", () => {
  const list = expiryCookies("www.epifrais.example");
  assert.ok(list.every((c) => /Max-Age=0/.test(c)));
  for (const name of ["__gads", "__gpi", "__eoi"]) {
    assert.ok(list.some((c) => c.startsWith(name + "=;") && !/Domain=/.test(c)), name + " hôte");
    assert.ok(list.some((c) => c.startsWith(name + "=;") && /Domain=www\.epifrais\.example/.test(c)), name + " www");
    assert.ok(list.some((c) => c.startsWith(name + "=;") && /Domain=epifrais\.example(?!\.)/.test(c)), name + " parent");
  }
  assert.ok(!list.some((c) => /Domain=example(?:;|$)/.test(c))); // jamais le suffixe public seul
  assert.equal(KEY, "epi-consent");
});
