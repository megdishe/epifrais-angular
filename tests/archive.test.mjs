import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load } from "./helpers.mjs";
import { jpegA, jpegB, note, id } from "./fixtures.mjs";

const { Vault, QuotaError, FREE_LIMIT } = await load("src/vault.ts");
const { exportZip, restoreFromFile } = await load("src/archive.ts");
const { MemoryDriver, toBase64 } = await load("src/fs.ts");
const fresh = (limit = FREE_LIMIT) => { const fs = new MemoryDriver(); return { fs, v: new Vault(fs, async () => limit) }; };
const asFile = (bytes, name = "x.zip") => new File([bytes], name);
const zipOf = (fs, path) => asFile(fs.files.get(path));

async function seeded() {
  const a = fresh();
  await a.v.save(note(1, { day: "2025-02-01" }), [jpegA]);
  await a.v.save(note(2), [jpegA, jpegB]);
  await a.v.archive("2025", "2025-01-01", "2025-12-31");
  return a;
}

test("export puis restauration dans un coffre vide : notes, archives et photos identiques", async () => {
  const a = await seeded();
  const res = await exportZip(a.v, a.fs, await a.v.all(), "Tout");
  assert.match(res.path, /^Exports\/EpiFrais-Tout-\d{4}-\d{2}-\d{2}\.zip$/);
  assert.equal(res.notes, 2);
  assert.equal(a.fs.files.has(res.path + ".tmp"), false);

  const b = fresh();
  assert.equal(await restoreFromFile(b.v, b.fs, zipOf(a.fs, res.path)), 2);
  assert.deepEqual((await b.v.all()).map(({ rev, ...n }) => n), (await a.v.all()).map(({ rev, ...n }) => n));
  assert.deepEqual(await b.v.pictures(id(2)), [jpegA, jpegB]);
  assert.equal((await b.v.archives())[0].name, "2025");
  assert.deepEqual([...b.fs.files.keys()].filter((k) => k.startsWith("Import")), []);
});

test("l'archive exportée est un ZIP standard lisible par d'autres outils", async () => {
  const a = await seeded();
  const res = await exportZip(a.v, a.fs, await a.v.all(), "Test");
  const dir = mkdtempSync(join(tmpdir(), "zip-"));
  const path = join(dir, "e.zip");
  (await import("node:fs")).writeFileSync(path, a.fs.files.get(res.path));
  const out = execFileSync("python3", ["-I", "-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print(sorted(z.namelist()))", path]).toString();
  assert.match(out, /^None/);
  assert.match(out, /data\.json/);
  assert.match(out, /images\/00000000-0000-4000-8000-000000000002-2\.jpg/);
});

test("restaure un ZIP fabriqué ailleurs (méthodes stockée et deflate)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zip-"));
  const path = join(dir, "f.zip");
  const manifest = JSON.stringify({ app: "epifrais", version: 2, notes: [note(1, { pages: 1 }), note(2, { pages: 1, archive: "Vieux" })] });
  execFileSync("python3", ["-I", "-c", `
import zipfile,sys,base64
z=zipfile.ZipFile(sys.argv[1],"w")
z.writestr("data.json",sys.argv[2],zipfile.ZIP_DEFLATED)
img=base64.b64decode(sys.argv[3])
z.writestr("images/00000000-0000-4000-8000-000000000001-1.jpg",img,zipfile.ZIP_STORED)
z.writestr("images/00000000-0000-4000-8000-000000000002-1.jpg",img,zipfile.ZIP_DEFLATED)
z.writestr("../../evil.txt","x")
z.close()`, path, manifest, Buffer.from(jpegA).toString("base64")]);
  const b = fresh();
  assert.equal(await restoreFromFile(b.v, b.fs, asFile(readFileSync(path))), 2);
  assert.deepEqual((await b.v.pictures(id(1)))[0], jpegA);
  assert.equal((await b.v.archives())[0].name, "Vieux");
  assert.equal([...b.fs.files.keys()].some((k) => k.includes("evil")), false);
});

test("restaurer deux fois ne duplique rien (la note existante est remplacée)", async () => {
  const a = await seeded();
  const res = await exportZip(a.v, a.fs, await a.v.all(), "x");
  const f = zipOf(a.fs, res.path);
  await restoreFromFile(a.v, a.fs, f);
  assert.equal((await a.v.all()).length, 2);
  assert.equal((await a.v.usage()).bytes, jpegA.length * 2 + jpegB.length);
  assert.equal([...a.fs.files.keys()].filter((k) => k.endsWith(".jpg") && k.startsWith("Justificatifs")).length, 3);
});

test("restauration refusée si elle dépasse le quota : rien n'est modifié, staging nettoyé", async () => {
  const a = await seeded();
  const res = await exportZip(a.v, a.fs, await a.v.all(), "x");
  const b = fresh(jpegA.length);
  await b.v.save(note(5), [jpegA]);
  await assert.rejects(restoreFromFile(b.v, b.fs, zipOf(a.fs, res.path)), (e) => e.name === "QuotaError");
  assert.deepEqual((await b.v.all()).map((n) => n.id), [id(5)]);
  assert.deepEqual([...b.fs.files.keys()].filter((k) => k.startsWith("Import")), []);
});

test("fichiers invalides : refus net, rien d'écrit", async () => {
  const b = fresh();
  const a = await seeded();
  const res = await exportZip(a.v, a.fs, await a.v.all(), "x");
  const good = a.fs.files.get(res.path);
  for (const bad of [new Uint8Array([1, 2, 3, 4, 5, 6]), good.slice(0, Math.floor(good.length / 2)), new TextEncoder().encode("{\"app\":\"autre\"}")]) {
    await assert.rejects(restoreFromFile(b.v, b.fs, asFile(bad)), /valide/);
  }
  assert.equal((await b.v.all()).length, 0);
  assert.deepEqual([...b.fs.files.keys()].filter((k) => k.startsWith("Import")), []);
});

test("une photo corrompue dans l'archive fait échouer toute la restauration", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zip-"));
  const path = join(dir, "g.zip");
  execFileSync("python3", ["-I", "-c", `
import zipfile,sys
z=zipfile.ZipFile(sys.argv[1],"w")
z.writestr("data.json",sys.argv[2])
z.writestr("images/00000000-0000-4000-8000-000000000001-1.jpg",b"pas un jpeg")
z.close()`, path, JSON.stringify({ app: "epifrais", version: 2, notes: [note(1, { pages: 1 })] })]);
  const b = fresh();
  await assert.rejects(restoreFromFile(b.v, b.fs, asFile(readFileSync(path))), /photo/);
  assert.equal((await b.v.all()).length, 0);
});

test("restaure l'ancienne sauvegarde JSON de la version web", async () => {
  const old = { app: "epifrais", version: 1, exportedAt: "2026-01-01T00:00:00Z", expenses: [{ ...note(3), images: ["data:image/jpeg;base64," + toBase64(jpegA)] }] };
  const b = fresh();
  assert.equal(await restoreFromFile(b.v, b.fs, asFile(JSON.stringify(old), "s.json")), 1);
  assert.deepEqual((await b.v.pictures(id(3)))[0], jpegA);
  old.expenses[0].gross = -5;
  await assert.rejects(restoreFromFile(b.v, b.fs, asFile(JSON.stringify(old), "s.json")));
});

test("export d'une seule archive, puis suppression : l'espace est libéré et la restauration le récupère", async () => {
  const a = await seeded();
  const arch = await a.v.listArchived("2025");
  const res = await exportZip(a.v, a.fs, arch, "2025");
  await a.v.deleteArchive("2025");
  assert.equal((await a.v.all()).length, 1);
  await restoreFromFile(a.v, a.fs, zipOf(a.fs, res.path));
  assert.equal((await a.v.archives())[0].notes, 1);
  assert.deepEqual((await a.v.pictures(id(1)))[0], jpegA);
});

test("export impossible : disque plein, aucun fichier partiel laissé", async () => {
  const a = await seeded();
  a.fs.capacity = [...a.fs.files.values()].reduce((s, f) => s + f.length, 0) + 10;
  await assert.rejects(exportZip(a.v, a.fs, await a.v.all(), "x"), /Espace insuffisant/);
  assert.deepEqual([...a.fs.files.keys()].filter((k) => k.startsWith("Exports")), []);
});

test("ZIP de PDF : un PDF par note, nommé date_catégorie_montant en lettres, doublons suffixés", async () => {
  const { exportPdfZip } = await load("src/archive.ts");
  const { expensePdf } = await load("src/ledger.ts");
  const a = fresh();
  await a.v.save(note(1, { day: "2025-03-12", category: "Restauration", gross: 1250 }), [jpegA]);
  await a.v.save(note(2, { day: "2025-03-12", category: "Restauration", gross: 1300, vat: 100 }), [jpegA, jpegB]);
  await a.v.save(note(3, { day: "2025-04-01", category: "Hébergement", gross: 8000, vat: 500 }), [jpegB]);
  const res = await exportPdfZip(a.v, a.fs, await a.v.all(), "2025", async (n, pics) =>
    expensePdf(n, pics.map((p) => "data:image/jpeg;base64," + Buffer.from(p).toString("base64"))));
  assert.equal(res.path.startsWith("Exports/EpiFrais-Notes-2025-"), true);
  const dir = mkdtempSync(join(tmpdir(), "zip-"));
  const path = join(dir, "p.zip");
  (await import("node:fs")).writeFileSync(path, a.fs.files.get(res.path));
  const out = execFileSync("python3", ["-I", "-c", `
import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None
for i in sorted(z.namelist()):
    d=z.read(i);assert d[:5]==b"%PDF-",i
    print(i,len(d))`, path]).toString();
  assert.match(out, /2025-03-12_Restauration_treize-euros-1\.pdf/);
  assert.match(out, /2025-03-12_Restauration_treize-euros-2\.pdf/);
  assert.match(out, /2025-04-01_Hebergement_quatre-vingts-euros\.pdf/);
  assert.equal(out.trim().split("\n").length, 3);
});
