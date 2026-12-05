import { t } from "./i18n";
// Coffre de justificatifs : notes + photos JPEG stockées en fichiers sur l'appareil.
// Aucune donnée ne quitte l'iPhone. Importable en Node (pilote mémoire) pour les tests.
import { cats, type Expense } from "./ledger";
import type { FileDriver } from "./fs";

export const FREE_LIMIT = 500_000_000; // 500 Mo (décimaux, comme l'affiche iOS)
export const DISK_RESERVE = 200_000_000; // espace laissé libre à iOS en abonnement
export const MAX_PAGES = 8;
export const MAX_PAGE_BYTES = 15_000_000;
export const MAX_NOTES = 20_000;
const DIR = "Justificatifs";
const INDEX = DIR + "/index.json";

export interface Note extends Expense {
  pages: number;
  bytes: number;
  rev: number; // dossier de photos : pics/<id>-<rev>
  archive?: string;
}
interface Index { app: "epifrais"; version: 1; notes: Note[] }
export interface ArchiveInfo { name: string; notes: number; bytes: number; from: string; to: string }
export interface Usage { notes: number; archived: number; bytes: number; archivedBytes: number }
export type Source = { bytes: Uint8Array } | { path: string };
export interface Incoming { expense: Expense; archive?: string; pages: Source[] }

export class QuotaError extends Error {
  constructor(public used: number, public needed: number, public limit: number) {
    super(t("Espace de stockage ÉpiFrais insuffisant."));
    this.name = "QuotaError";
  }
}

/** Limite totale autorisée (octets) : 500 Mo en gratuit ; abonné : borné par la place libre si elle est connue. */
export function allowance(premium: boolean, used: number, diskFree: number | null): number {
  if (!premium) return FREE_LIMIT;
  if (diskFree == null) return Number.POSITIVE_INFINITY;
  return used + Math.max(0, diskFree - DISK_RESERVE);
}

export const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const archiveNameOk = (n: unknown): n is string => typeof n === "string" && /^[\p{L}\p{N} _.-]{1,40}$/u.test(n) && n.trim() === n;

/** Valide une note (sans les photos). Retourne une copie propre ; lève une erreur sinon. */
export function validateMeta(x: unknown): Expense {
  const e = x as Record<string, unknown>;
  const text = (v: unknown, max: number, min = 0) => typeof v === "string" && v.length >= min && v.length <= max;
  const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  const ok =
    e && typeof e === "object" &&
    typeof e["id"] === "string" && /^[0-9a-f-]{36}$/.test(e["id"] as string) &&
    text(e["merchant"], 100, 1) && (e["merchant"] as string).trim() !== "" &&
    isDay(e["day"]) && cats.includes(e["category"] as string) &&
    Number.isSafeInteger(e["gross"]) && (e["gross"] as number) > 0 && (e["gross"] as number) <= 999999999 &&
    Number.isSafeInteger(e["vat"]) && (e["vat"] as number) >= 0 && (e["vat"] as number) <= (e["gross"] as number) &&
    text(e["memo"], 500);
  if (!ok) throw new Error(t("Note invalide ou corrompue."));
  return { id: e["id"], day: e["day"], merchant: (e["merchant"] as string).trim(), category: e["category"], gross: e["gross"], vat: e["vat"], memo: e["memo"] } as Expense;
}

const byDate = (a: Expense, b: Expense) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.id < b.id ? 1 : -1);
const diskFull = (e: unknown) => /space|ENOSPC|full|quota/i.test(String((e as Error)?.message ?? e));

export class Vault {
  private notes: Note[] = [];
  private loaded = false;
  private chain: Promise<unknown> = Promise.resolve();

  /** `limit(used)` renvoie le plafond d'octets en vigueur (gratuit / abonné). */
  constructor(private fs: FileDriver, private limit: (used: number) => Promise<number>) {}

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(async () => { await this.ensureLoaded(); return fn(); });
    this.chain = next.catch(() => undefined);
    return next;
  }
  private dir = (n: Pick<Note, "id" | "rev">) => `${DIR}/pics/${n.id}-${n.rev}`;
  private used() { return this.notes.reduce((s, n) => s + n.bytes, 0); }

  private async ensureLoaded() {
    if (this.loaded) return;
    const raw = await this.fs.read(INDEX);
    if (raw) {
      let idx: Index;
      try { idx = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new Error(t("L’index des justificatifs est illisible. Aucune donnée n’a été modifiée.")); }
      if (!idx || idx.app !== "epifrais" || !Array.isArray(idx.notes)) throw new Error(t("L’index des justificatifs est illisible. Aucune donnée n’a été modifiée."));
      this.notes = idx.notes;
    }
    this.loaded = true;
    await this.sweep();
  }
  /** Après un arrêt brutal : supprime les dossiers de photos et fichiers temporaires que l'index ne référence pas. */
  private async sweep() {
    try {
      const keep = new Set(this.notes.map((n) => `${n.id}-${n.rev}`));
      for (const d of await this.fs.list(DIR + "/pics")) if (!keep.has(d)) await this.fs.remove(`${DIR}/pics/${d}`);
      await this.fs.remove(INDEX + ".tmp");
      await this.fs.remove("Import"); // restauration interrompue
    } catch { /* nettoyage au mieux */ }
  }
  /** Écriture atomique : fichier temporaire puis renommage. */
  private async commit(next: Note[]) {
    const idx: Index = { app: "epifrais", version: 1, notes: next };
    try {
      await this.fs.write(INDEX + ".tmp", new TextEncoder().encode(JSON.stringify(idx)));
      await this.fs.rename(INDEX + ".tmp", INDEX);
    } catch (e) {
      await this.fs.remove(INDEX + ".tmp").catch(() => undefined);
      throw diskFull(e) ? new Error(t("Espace insuffisant sur l’iPhone.")) : e;
    }
    this.notes = next;
  }

  // ----- lecture -----
  list(): Promise<Note[]> { return this.run(async () => this.notes.filter((n) => !n.archive).sort(byDate)); }
  listArchived(name: string): Promise<Note[]> { return this.run(async () => this.notes.filter((n) => n.archive === name).sort(byDate)); }
  all(): Promise<Note[]> { return this.run(async () => [...this.notes].sort(byDate)); }
  archives(): Promise<ArchiveInfo[]> {
    return this.run(async () => {
      const m = new Map<string, ArchiveInfo>();
      for (const n of this.notes) {
        if (!n.archive) continue;
        const a = m.get(n.archive) ?? { name: n.archive, notes: 0, bytes: 0, from: n.day, to: n.day };
        a.notes++; a.bytes += n.bytes;
        if (n.day < a.from) a.from = n.day;
        if (n.day > a.to) a.to = n.day;
        m.set(n.archive, a);
      }
      return [...m.values()].sort((a, b) => (a.to < b.to ? 1 : -1));
    });
  }
  usage(): Promise<Usage> {
    return this.run(async () => {
      const arch = this.notes.filter((n) => n.archive);
      return { notes: this.notes.length - arch.length, archived: arch.length, bytes: this.used(), archivedBytes: arch.reduce((s, n) => s + n.bytes, 0) };
    });
  }
  pictures(id: string): Promise<Uint8Array[]> {
    return this.run(async () => {
      const n = this.notes.find((x) => x.id === id);
      if (!n) return [];
      const out: Uint8Array[] = [];
      for (let i = 1; i <= n.pages; i++) {
        const b = await this.fs.read(`${this.dir(n)}/${i}.jpg`);
        if (!b) throw new Error(t("Une photo de justificatif est introuvable."));
        out.push(b);
      }
      return out;
    });
  }

  // ----- écriture -----
  /** Crée ou remplace une note. `pages` omis : les photos existantes sont conservées. */
  save(expense: Expense, pages?: Uint8Array[]): Promise<void> {
    return this.run(async () => {
      const meta = validateMeta(expense);
      const old = this.notes.find((n) => n.id === meta.id);
      if (!pages && !old) throw new Error(t("Ajoutez au moins une photo de justificatif."));
      if (!pages) {
        await this.commit(this.notes.map((n) => (n.id === meta.id ? { ...n, ...meta } : n)));
        return;
      }
      if (pages.length < 1 || pages.length > MAX_PAGES) throw new Error(t("Une note comporte de 1 à {n} photos.", { n: MAX_PAGES }));
      for (const p of pages) {
        if (!isJpeg(p)) throw new Error(t("Photo invalide (JPEG attendu)."));
        if (p.length > MAX_PAGE_BYTES) throw new Error(t("Photo trop volumineuse."));
      }
      const bytes = pages.reduce((s, p) => s + p.length, 0);
      await this.room(bytes, old?.bytes ?? 0);
      const note: Note = { ...meta, pages: pages.length, bytes, rev: (old?.rev ?? 0) + 1, archive: old?.archive };
      if (!note.archive) delete note.archive;
      try {
        for (let i = 0; i < pages.length; i++) await this.fs.write(`${this.dir(note)}/${i + 1}.jpg`, pages[i]);
        await this.commit([...this.notes.filter((n) => n.id !== meta.id), note]);
      } catch (e) {
        await this.fs.remove(this.dir(note)).catch(() => undefined);
        throw diskFull(e) ? new Error(t("Espace insuffisant sur l’iPhone.")) : e;
      }
      if (old) await this.fs.remove(this.dir(old)).catch(() => undefined);
    });
  }
  remove(id: string): Promise<void> {
    return this.run(async () => {
      const old = this.notes.find((n) => n.id === id);
      if (!old) return;
      await this.commit(this.notes.filter((n) => n.id !== id));
      await this.fs.remove(this.dir(old)).catch(() => undefined);
    });
  }
  /** Supprime tout (réinitialisation demandée par l'utilisateur). */
  removeAll(): Promise<void> {
    return this.run(async () => {
      await this.commit([]);
      await this.fs.remove(DIR + "/pics").catch(() => undefined);
    });
  }

  // ----- archives -----
  /** Place dans l'archive `name` les notes actives dont la date est comprise (incluse) entre `from` et `to`. */
  archive(name: string, from: string, to: string): Promise<number> {
    return this.run(async () => {
      if (!archiveNameOk(name)) throw new Error(t("Nom d’archive invalide."));
      const hit = this.notes.filter((n) => !n.archive && n.day >= from && n.day <= to);
      if (!hit.length) return 0;
      const ids = new Set(hit.map((n) => n.id));
      await this.commit(this.notes.map((n) => (ids.has(n.id) ? { ...n, archive: name } : n)));
      return hit.length;
    });
  }
  unarchive(name: string): Promise<number> {
    return this.run(async () => {
      const hit = this.notes.filter((n) => n.archive === name);
      await this.commit(this.notes.map((n) => { if (n.archive !== name) return n; const { archive: _a, ...rest } = n; return rest; }));
      return hit.length;
    });
  }
  /** Supprime définitivement une archive. À n'appeler qu'après un export réussi et une confirmation. */
  deleteArchive(name: string): Promise<number> {
    return this.run(async () => {
      const hit = this.notes.filter((n) => n.archive === name);
      await this.commit(this.notes.filter((n) => n.archive !== name));
      for (const n of hit) await this.fs.remove(this.dir(n)).catch(() => undefined);
      return hit.length;
    });
  }

  // ----- import (restauration) : tout ou rien -----
  /** Valide tout, vérifie la place, puis intègre. Les fichiers `path` sont déplacés (pas copiés). */
  importMany(items: Incoming[]): Promise<number> {
    return this.run(async () => {
      if (items.length > MAX_NOTES) throw new Error(t("Trop de notes dans ce fichier."));
      const seen = new Set<string>();
      const prepared: { note: Note; pages: Source[]; sizes: number[] }[] = [];
      for (const it of items) {
        const meta = validateMeta(it.expense);
        if (seen.has(meta.id)) throw new Error(t("Fichier invalide : note en double."));
        seen.add(meta.id);
        if (it.archive !== undefined && !archiveNameOk(it.archive)) throw new Error(t("Fichier invalide : nom d’archive."));
        if (it.pages.length < 1 || it.pages.length > MAX_PAGES) throw new Error(t("Fichier invalide : nombre de photos."));
        const sizes: number[] = [];
        for (const p of it.pages) {
          let head: Uint8Array, size: number;
          if ("bytes" in p) { head = p.bytes; size = p.bytes.length; }
          else {
            const s = await this.fs.size(p.path);
            if (s == null) throw new Error(t("Fichier invalide : photo manquante."));
            size = s; head = await this.fs.readRange(p.path, 0, 4);
          }
          if (!isJpeg(head) || size > MAX_PAGE_BYTES) throw new Error(t("Fichier invalide : photo non conforme."));
          sizes.push(size);
        }
        const old = this.notes.find((n) => n.id === meta.id);
        const note: Note = { ...meta, pages: sizes.length, bytes: sizes.reduce((a, b) => a + b, 0), rev: (old?.rev ?? 0) + 1, ...(it.archive ? { archive: it.archive } : {}) };
        prepared.push({ note, pages: it.pages, sizes });
      }
      const replaced = this.notes.filter((n) => seen.has(n.id));
      await this.room(prepared.reduce((s, p) => s + p.note.bytes, 0), replaced.reduce((s, n) => s + n.bytes, 0));
      const written: Note[] = [];
      try {
        for (const p of prepared) {
          written.push(p.note);
          for (let i = 0; i < p.pages.length; i++) {
            const dest = `${this.dir(p.note)}/${i + 1}.jpg`;
            const s = p.pages[i];
            if ("bytes" in s) await this.fs.write(dest, s.bytes);
            else await this.fs.rename(s.path, dest);
          }
        }
        await this.commit([...this.notes.filter((n) => !seen.has(n.id)), ...prepared.map((p) => p.note)]);
      } catch (e) {
        for (const n of written) await this.fs.remove(this.dir(n)).catch(() => undefined);
        throw diskFull(e) ? new Error(t("Espace insuffisant sur l’iPhone.")) : e;
      }
      for (const n of replaced) await this.fs.remove(this.dir(n)).catch(() => undefined);
      return prepared.length;
    });
  }

  private async room(extra: number, reclaim: number) {
    const used = this.used();
    const limit = await this.limit(used);
    if (used - reclaim + extra > limit) throw new QuotaError(used, used - reclaim + extra, limit);
  }
  /** Place disponible avant d'atteindre le plafond (pour borner une restauration en cours). */
  free(): Promise<number> {
    return this.run(async () => { const used = this.used(); return Math.max(0, (await this.limit(used)) - used); });
  }
}
