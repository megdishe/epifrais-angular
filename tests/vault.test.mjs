import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./helpers.mjs";
import { jpegA, jpegB, note, id } from "./fixtures.mjs";

const { Vault, QuotaError, allowance, FREE_LIMIT, DISK_RESERVE } = await load("src/vault.ts");
const { MemoryDriver } = await load("src/fs.ts");
const fresh = (limit = FREE_LIMIT) => { const fs = new MemoryDriver(); return { fs, v: new Vault(fs, async () => limit) }; };

test("enregistre, relit et classe par date", async () => {
  const { v } = fresh();
  await v.save(note(1), [jpegA]);
  await v.save(note(2, { day: "2026-05-02" }), [jpegA, jpegB]);
  const list = await v.list();
  assert.deepEqual(list.map((n) => n.id), [id(2), id(1)]);
  const pics = await v.pictures(id(2));
  assert.equal(pics.length, 2);
  assert.deepEqual(pics[1], jpegB);
});

test("les données survivent à un redémarrage (nouvel objet, mêmes fichiers)", async () => {
  const { fs, v } = fresh();
  await v.save(note(1), [jpegA]);
  const v2 = new Vault(fs, async () => FREE_LIMIT);
  assert.equal((await v2.list()).length, 1);
});

test("refuse les notes et photos invalides sans rien écrire", async () => {
  const { fs, v } = fresh();
  await assert.rejects(v.save(note(1, { merchant: "" }), [jpegA]));
  await assert.rejects(v.save(note(1, { vat: 99999 }), [jpegA]));
  await assert.rejects(v.save(note(1), [new Uint8Array([1, 2, 3, 4, 5])]));
  await assert.rejects(v.save(note(1), []));
  await assert.rejects(v.save(note(1)));
  assert.equal(fs.files.size, 0);
});

test("modifier une note sans photos conserve les photos ; remplacer les photos nettoie l'ancienne version", async () => {
  const { fs, v } = fresh();
  await v.save(note(1), [jpegA]);
  await v.save(note(1, { merchant: "Autre" }));
  assert.equal((await v.list())[0].merchant, "Autre");
  assert.deepEqual((await v.pictures(id(1)))[0], jpegA);
  await v.save(note(1), [jpegB]);
  assert.deepEqual((await v.pictures(id(1)))[0], jpegB);
  assert.equal([...fs.files.keys()].filter((k) => k.endsWith(".jpg")).length, 1);
});

test("supprimer retire les fichiers", async () => {
  const { fs, v } = fresh();
  await v.save(note(1), [jpegA]);
  await v.remove(id(1));
  assert.equal((await v.list()).length, 0);
  assert.equal([...fs.files.keys()].filter((k) => k.endsWith(".jpg")).length, 0);
});

test("quota : refuse au-delà de la limite et ne modifie rien", async () => {
  const { fs, v } = fresh(jpegA.length + 5);
  await v.save(note(1), [jpegA]);
  const before = fs.files.size;
  await assert.rejects(v.save(note(2), [jpegA]), (e) => e instanceof QuotaError);
  assert.equal(fs.files.size, before);
  assert.equal((await v.list()).length, 1);
});

test("quota : remplacer une photo par une plus petite est accepté à la limite", async () => {
  const { v } = fresh(jpegB.length);
  await v.save(note(1), [jpegB]);
  await v.save(note(1), [jpegA]);
  assert.equal((await v.usage()).bytes, jpegA.length);
});

test("disque plein pendant l'écriture : annule proprement", async () => {
  const { fs, v } = fresh();
  await v.save(note(1), [jpegA]);
  fs.capacity = [...fs.files.values()].reduce((s, f) => s + f.length, 0) + 3;
  await assert.rejects(v.save(note(2), [jpegA]), /Espace insuffisant/);
  assert.equal((await v.list()).length, 1);
  assert.equal([...fs.files.keys()].filter((k) => k.endsWith(".jpg")).length, 1);
});

test("un index corrompu bloque l'app sans rien écraser", async () => {
  const { fs, v } = fresh();
  await v.save(note(1), [jpegA]);
  fs.files.set("Justificatifs/index.json", new TextEncoder().encode("{pas du json"));
  const v2 = new Vault(fs, async () => FREE_LIMIT);
  await assert.rejects(v2.list(), /illisible/);
  assert.equal(new TextDecoder().decode(fs.files.get("Justificatifs/index.json")), "{pas du json");
});

test("après un arrêt brutal, les dossiers orphelins sont nettoyés", async () => {
  const { fs, v } = fresh();
  await v.save(note(1), [jpegA]);
  fs.files.set("Justificatifs/pics/" + id(9) + "-1/1.jpg", jpegA);
  fs.files.set("Justificatifs/index.json.tmp", new Uint8Array([1]));
  const v2 = new Vault(fs, async () => FREE_LIMIT);
  await v2.list();
  assert.equal(fs.files.has("Justificatifs/pics/" + id(9) + "-1/1.jpg"), false);
  assert.equal(fs.files.has("Justificatifs/index.json.tmp"), false);
});

test("archiver une période masque les notes actives mais les garde (et compte l'espace)", async () => {
  const { v } = fresh();
  await v.save(note(1, { day: "2025-02-01" }), [jpegA]);
  await v.save(note(2, { day: "2026-02-01" }), [jpegA]);
  assert.equal(await v.archive("2025", "2025-01-01", "2025-12-31"), 1);
  assert.deepEqual((await v.list()).map((n) => n.id), [id(2)]);
  const arch = await v.archives();
  assert.equal(arch.length, 1);
  assert.equal(arch[0].notes, 1);
  const u = await v.usage();
  assert.equal(u.archived, 1);
  assert.equal(u.bytes, jpegA.length * 2);
  assert.equal(await v.unarchive("2025"), 1);
  assert.equal((await v.list()).length, 2);
});

test("supprimer une archive libère l'espace", async () => {
  const { v } = fresh();
  await v.save(note(1, { day: "2025-02-01" }), [jpegA]);
  await v.archive("2025", "2025-01-01", "2025-12-31");
  await v.deleteArchive("2025");
  assert.equal((await v.usage()).bytes, 0);
});

test("noms d'archive dangereux refusés", async () => {
  const { v } = fresh();
  await v.save(note(1), [jpegA]);
  await assert.rejects(v.archive("../x", "2000-01-01", "2100-01-01"));
});

test("plafond : 500 Mo gratuit ; abonné borné par la place libre moins la réserve", () => {
  assert.equal(allowance(false, 0, 10e12), 500_000_000);
  assert.equal(allowance(true, 1000, 5e9), 1000 + 5e9 - DISK_RESERVE);
  assert.equal(allowance(true, 1000, 100), 1000);
  assert.equal(allowance(true, 1000, null), Infinity);
});
