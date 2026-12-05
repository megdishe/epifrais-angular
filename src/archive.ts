import { t } from "./i18n";
// Export (ZIP) et restauration des justificatifs. Tout est traité par morceaux :
// jamais le contenu entier d'une archive en mémoire (limite de la WebView iOS).
import { Unzip, UnzipInflate, UnzipPassThrough, Zip, ZipDeflate, strToU8 } from "fflate";
import type { FileDriver } from "./fs";
import { fromBase64 } from "./fs";
import { uniqueNames, periodSlug, type AmountStyle } from "./naming";
import { QuotaError, MAX_NOTES, MAX_PAGE_BYTES, archiveNameOk, validateMeta, type Incoming, type Note, type Vault } from "./vault";

const FORMAT = 2;
const CHUNK = 64 * 1024; // petit : borne la mémoire en cas d'archive piégée (décompression)
const JSON_LIMIT = 150_000_000;
const DATA_LIMIT = 40_000_000;
const JPEG_URL = "data:image/jpeg;base64,";
const IMG = /^images\/([0-9a-f-]{36})-([1-8])\.jpg$/;

export interface ExportResult { path: string; bytes: number; notes: number }
const safe = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "export";

/** Écrit une archive ZIP dans « Exports/ » (visible dans Fichiers) : data.json puis les photos, une par une. */
export async function exportZip(vault: Vault, fs: FileDriver, notes: Note[], label: string, now = new Date()): Promise<ExportResult> {
  if (!notes.length) throw new Error(t("Rien à exporter."));
  const name = `Exports/EpiFrais-${safe(label)}-${now.toISOString().slice(0, 10)}.zip`;
  const tmp = name + ".tmp";
  await fs.remove(tmp);
  let queue: Promise<void> = Promise.resolve();
  let bytes = 0;
  let zipError: Error | undefined;
  const zip = new Zip((err, chunk) => {
    if (err) { zipError = err; return; }
    bytes += chunk.length;
    queue = queue.then(() => fs.append(tmp, chunk));
  });
  try {
    const manifest = {
      app: "epifrais", version: FORMAT, exportedAt: now.toISOString(),
      notes: notes.map((n) => ({ id: n.id, day: n.day, merchant: n.merchant, category: n.category, gross: n.gross, vat: n.vat, memo: n.memo, pages: n.pages, ...(n.archive ? { archive: n.archive } : {}) })),
    };
    const meta = new ZipDeflate("data.json", { level: 6 });
    zip.add(meta);
    meta.push(strToU8(JSON.stringify(manifest)), true);
    await queue;
    for (const n of notes) {
      const pics = await vault.pictures(n.id);
      for (let i = 0; i < pics.length; i++) {
        const f = new ZipDeflate(`images/${n.id}-${i + 1}.jpg`, { level: 0 }); // JPEG déjà compressé
        zip.add(f);
        f.push(pics[i], true);
        await queue;
        if (zipError) throw zipError;
      }
    }
    zip.end();
    await queue;
    if (zipError) throw zipError;
    await fs.rename(tmp, name);
  } catch (e) {
    await fs.remove(tmp).catch(() => undefined);
    throw /space|ENOSPC|full/i.test(String((e as Error)?.message)) ? new Error(t("Espace insuffisant sur l’iPhone pour créer l’export.")) : e;
  }
  return { path: name, bytes, notes: notes.length };
}

/** ZIP de PDF : un PDF par note, nommé « date_catégorie_montant-en-lettres.pdf ». `makePdf` produit un PDF à la fois. */
export async function exportPdfZip(
  vault: Vault,
  fs: FileDriver,
  notes: Note[],
  period: string,
  makePdf: (note: Note, pictures: Uint8Array[]) => Promise<Uint8Array>,
  now = new Date(),
  style: AmountStyle = "letters",
): Promise<ExportResult> {
  if (!notes.length) throw new Error(t("Rien à exporter."));
  const ordered = [...notes].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id < b.id ? -1 : 1));
  const names = uniqueNames(ordered, style);
  const name = `Exports/EpiFrais-Notes-${periodSlug(period)}-${now.toISOString().slice(0, 10)}.zip`;
  const tmp = name + ".tmp";
  await fs.remove(tmp);
  let queue: Promise<void> = Promise.resolve();
  let bytes = 0;
  let zipError: Error | undefined;
  const zip = new Zip((err, chunk) => {
    if (err) { zipError = err; return; }
    bytes += chunk.length;
    queue = queue.then(() => fs.append(tmp, chunk));
  });
  try {
    for (const [i, n] of ordered.entries()) {
      const pdf = await makePdf(n, await vault.pictures(n.id));
      const f = new ZipDeflate(names[i], { level: 0 }); // PDF déjà compressé
      zip.add(f);
      f.push(pdf, true);
      await queue;
      if (zipError) throw zipError;
    }
    zip.end();
    await queue;
    if (zipError) throw zipError;
    await fs.rename(tmp, name);
  } catch (e) {
    await fs.remove(tmp).catch(() => undefined);
    throw /space|ENOSPC|full/i.test(String((e as Error)?.message)) ? new Error(t("Espace insuffisant sur l’iPhone pour créer l’export.")) : e;
  }
  return { path: name, bytes, notes: ordered.length };
}

const invalid = () => new Error(t("Ce fichier n’est pas une sauvegarde ÉpiFrais valide."));

/** Restaure depuis un fichier choisi par l'utilisateur : archive ZIP (v2) ou ancienne sauvegarde JSON (v1). */
export async function restoreFromFile(vault: Vault, fs: FileDriver, file: File): Promise<number> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head[0] === 0x50 && head[1] === 0x4b) return restoreZip(vault, fs, file);
  if (head[0] === 0x7b || head[0] === 0xef || head[0] === 0x20) return restoreJsonV1(vault, file);
  throw invalid();
}

async function restoreJsonV1(vault: Vault, file: File): Promise<number> {
  if (file.size > JSON_LIMIT) throw new Error(t("Cette ancienne sauvegarde est trop volumineuse pour être lue d’un bloc."));
  let data: { app?: unknown; version?: unknown; expenses?: unknown };
  try { data = JSON.parse((await file.text()).replace(/^﻿/, "")); } catch { throw invalid(); }
  if (!data || data.app !== "epifrais" || data.version !== 1 || !Array.isArray(data.expenses) || data.expenses.length > MAX_NOTES) throw invalid();
  const items: Incoming[] = data.expenses.map((x: Record<string, unknown>) => {
    const images = x?.["images"];
    if (!Array.isArray(images) || images.length < 1 || images.length > 8) throw invalid();
    return {
      expense: validateMeta(x),
      pages: images.map((u: unknown) => {
        if (typeof u !== "string" || !u.startsWith(JPEG_URL) || !/^[A-Za-z0-9+/]+={0,2}$/.test(u.slice(JPEG_URL.length))) throw invalid();
        return { bytes: fromBase64(u.slice(JPEG_URL.length)) };
      }),
    };
  });
  return vault.importMany(items);
}

async function restoreZip(vault: Vault, fs: FileDriver, file: File): Promise<number> {
  const stage = `Import/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const room = await vault.free();
  let staged = 0;
  let failure: Error | undefined;
  let queue: Promise<void> = Promise.resolve();
  const json: Uint8Array[] = [];
  let jsonSize = 0;
  let sawData = false;
  const names = new Set<string>();

  const u = new Unzip();
  u.register(UnzipInflate);
  u.register(UnzipPassThrough);
  u.onfile = (f) => {
    const isData = f.name === "data.json";
    const m = IMG.exec(f.name);
    if ((!isData && !m) || names.has(f.name)) return; // tout autre nom est ignoré (jamais écrit)
    names.add(f.name);
    if (isData) sawData = true;
    const target = isData ? "" : `${stage}/${m![1]}-${m![2]}.jpg`;
    let size = 0;
    f.ondata = (err, chunk) => {
      if (failure) return;
      if (err) { failure = invalid(); return; }
      size += chunk.length;
      if (isData) {
        jsonSize += chunk.length;
        if (size > DATA_LIMIT) { failure = invalid(); f.terminate(); return; }
        json.push(chunk.slice());
        return;
      }
      staged += chunk.length;
      if (size > MAX_PAGE_BYTES) { failure = invalid(); f.terminate(); return; }
      if (staged > room) { failure = new QuotaError(0, staged, room); f.terminate(); return; }
      const copy = chunk.slice();
      queue = queue.then(() => fs.append(target, copy));
    };
    f.start();
  };

  try {
    for (let off = 0; off < file.size; off += CHUNK) {
      const chunk = new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer());
      try { u.push(chunk, off + CHUNK >= file.size); } catch { throw invalid(); }
      await queue;
      if (failure) throw failure;
    }
    if (!sawData || jsonSize === 0) throw invalid();
    let manifest: { app?: unknown; version?: unknown; notes?: unknown };
    try {
      const all = new Uint8Array(jsonSize);
      let p = 0;
      for (const c of json) { all.set(c, p); p += c.length; }
      manifest = JSON.parse(new TextDecoder().decode(all));
    } catch { throw invalid(); }
    if (!manifest || manifest.app !== "epifrais" || manifest.version !== FORMAT || !Array.isArray(manifest.notes) || manifest.notes.length > MAX_NOTES) throw invalid();
    const items: Incoming[] = manifest.notes.map((x: Record<string, unknown>) => {
      const expense = validateMeta(x);
      const pages = x["pages"];
      if (!Number.isInteger(pages) || (pages as number) < 1 || (pages as number) > 8) throw invalid();
      const archive = x["archive"];
      if (archive !== undefined && !archiveNameOk(archive)) throw invalid();
      return { expense, archive: archive as string | undefined, pages: Array.from({ length: pages as number }, (_, i) => ({ path: `${stage}/${expense.id}-${i + 1}.jpg` })) };
    });
    return await vault.importMany(items);
  } finally {
    await queue.catch(() => undefined); // laisse finir les écritures en cours avant de nettoyer
    await fs.remove(stage).catch(() => undefined);
  }
}
