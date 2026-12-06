import {
  Component,
  signal,
  computed,
  inject,
  ChangeDetectorRef,
  HostListener,
} from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import {
  form as signalForm,
  FormField,
  required,
} from "@angular/forms/signals";
import { FormsModule } from "@angular/forms";
import { Icon } from "./icon";
import { Vault, QuotaError, allowance, FREE_LIMIT, type Note, type ArchiveInfo, type Usage } from "./vault";
import { capacitorDriver, fromBase64, toBase64, type FileDriver } from "./fs";
import { exportZip, exportPdfZip, restoreFromFile } from "./archive";
import { pdfName } from "./naming";
import { nativeBilling, noBilling, type Billing } from "./billing";
import { nativeAds, noAds, type Ads } from "./ads";
import { isNative, openUrl, shareFile } from "./native";
import { CONFIG } from "./config";
import {
  cats,
  icons,
  Expense,
  euros,
  megabytes,
  iso,
  monthLabel,
  dateLabel,
  cents,
  picture,
  report,
  csv,
  expensePdf,
} from "./ledger";
import { extract } from "./receipt";
import { t, lang, setLang } from "./i18n";
import type { AmountStyle } from "./naming";
import { readLines } from "./ocr";
import { canScan, scanPages } from "./scanner";
import { pdfToJpegs } from "./pdfimport";
const today = iso(new Date()),
  empty = () => ({
    id: "",
    day: "",
    merchant: "",
    category: "",
    gross: "",
    vat: "",
    memo: "",
  });
const JPEG_URL = "data:image/jpeg;base64,";
const toUrl = (b: Uint8Array) => JPEG_URL + toBase64(b);
const fromUrl = (u: string) => fromBase64(u.slice(JPEG_URL.length));

@Component({
  selector: "epi-app",
  standalone: true,
  imports: [FormsModule, FormField, Icon],
  templateUrl: "./app.html",
})
class App {
  t = t;
  lang = lang;
  setLang = setLang;
  nameStyle = signal<AmountStyle>(((): AmountStyle => { try { return localStorage.getItem("app.nameStyle") === "digits" ? "digits" : "letters"; } catch { return "letters"; } })());
  setNameStyle(v: AmountStyle) {
    this.nameStyle.set(v);
    try { localStorage.setItem("app.nameStyle", v); } catch { /* ignoré */ }
  }
  cats = cats;
  icons = icons;
  euros = euros;
  dateLabel = dateLabel;
  monthLabel = monthLabel;
  allYears = () => this.years;
  megabytes = megabytes;
  freeLimit = FREE_LIMIT;
  rows = signal<Note[]>([]);
  usage: Usage = { notes: 0, archived: 0, bytes: 0, archivedBytes: 0 };
  archives: ArchiveInfo[] = [];
  archiveRows: Note[] = [];
  openArchive = "";
  exported = new Set<string>();
  yearToArchive = "";
  premium = false;
  price: string | null = null;
  native = isNative();
  month = signal(today.slice(0, 7));
  cat = signal("");
  search = signal("");
  view = "overview";
  message = "";
  err = "";
  deviceError = "";
  loading = true;
  busy = false;
  scanBusy = false;
  exporting = false;
  editing = false;
  confirmRemove = false;
  confirmWipe = false;
  confirmDelete = "";
  confirmExports = false;
  storageBusy = false;
  imagesChanged = false;
  ready = false;
  private _modal = "";
  private _large = "";
  private adOn = false;
  private fs!: FileDriver;
  private vault!: Vault;
  private billing: Billing = noBilling;
  private ads: Ads = noAds;
  readonly draft = signal(empty());
  readonly fields = signalForm(this.draft, (p) => {
    required(p.merchant);
    required(p.day);
    required(p.category);
    required(p.gross);
    required(p.vat);
  });
  private cd = inject(ChangeDetectorRef);
  get modal() { return this._modal; }
  set modal(v: string) { this._modal = v; this.syncAds(); }
  get large() { return this._large; }
  set large(v: string) { this._large = v; this.syncAds(); }
  get form() {
    return this.draft();
  }
  set form(v: ReturnType<typeof empty>) {
    this.draft.set(v);
  }
  images: string[] = [];
  scanText = "";
  scanSeq = 0;
  get months() {
    return [...new Set([today.slice(0, 7), this.month(), ...this.rows().map((r) => r.day.slice(0, 7))])].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort().reverse();
  }
  get years() {
    return [...new Set(this.rows().map((r) => r.day.slice(0, 4)))].sort().reverse();
  }
  readonly filtered = computed(() =>
    this.rows().filter(
      (r) =>
        (!this.month() || r.day.startsWith(this.month())) &&
        (!this.cat() || r.category === this.cat()) &&
        (!this.search() || (r.merchant + " " + r.memo).toLocaleLowerCase().includes(this.search().toLocaleLowerCase())),
    ),
  );
  get total() {
    return this.filtered().reduce((s, r) => s + r.gross, 0);
  }
  get vat() {
    return this.filtered().reduce((s, r) => s + r.vat, 0);
  }
  get counts() {
    return cats
      .map((name, i) => ({
        name,
        icon: icons[i],
        n: this.filtered().filter((r) => r.category === name).length,
        sum: this.filtered().filter((r) => r.category === name).reduce((s, r) => s + r.gross, 0),
      }))
      .filter((c) => c.n)
      .sort((a, b) => b.sum - a.sum);
  }
  get label() {
    return { overview: t("Tableau de bord"), expenses: t("Mes dépenses"), exports: t("Exports"), archives: t("Archives"), settings: t("Réglages") }[this.view] ?? "";
  }
  /** Part du plafond gratuit utilisée (0 à 100) ; abonné : pas de plafond. */
  get meter() {
    return this.premium ? 0 : Math.min(100, Math.round((100 * this.usage.bytes) / FREE_LIMIT));
  }
  get overQuota() {
    return !this.premium && this.usage.bytes > FREE_LIMIT;
  }

  async ngOnInit() {
    this.applyTheme();
    try {
      this.fs = await capacitorDriver();
      this.billing = this.native ? await nativeBilling() : noBilling;
      this.ads = this.native ? await nativeAds() : noAds;
      this.vault = new Vault(this.fs, async (used) => allowance(this.premium, used, null));
      this.premium = await this.billing.isPremium();
      void this.billing.price().then((p) => { this.price = p; this.cd.markForCheck(); });
    } catch (e) {
      this.deviceError = this.failure(e);
    }
    await this.reload();
    this.ready = true;
    this.syncAds();
  }
  /** Bannière : formule gratuite uniquement, jamais pendant l'affichage d'un justificatif. */
  syncAds() {
    const want = this.ready && !this.premium && !this._modal && !this._large;
    if (want === this.adOn) return;
    this.adOn = want;
    document.body.classList.toggle("has-ad", want);
    if (want) {
      const bar = document.querySelector("aside") as HTMLElement | null;
      const margin = bar && getComputedStyle(bar).position === "fixed" ? Math.round(bar.getBoundingClientRect().height) : 0;
      void this.ads.show(margin);
    } else void this.ads.hide();
  }
  async reload() {
    this.loading = true;
    try {
      this.rows.set(await this.vault.list());
      this.usage = await this.vault.usage();
      this.archives = await this.vault.archives();
      if (this.openArchive) {
        this.archiveRows = await this.vault.listArchived(this.openArchive);
        if (!this.archiveRows.length) this.openArchive = "";
      }
      this.deviceError = "";
    } catch (e) {
      this.deviceError = this.failure(e);
    } finally {
      this.loading = false;
      this.cd.markForCheck();
    }
  }
  failure(e: unknown) {
    if (e instanceof QuotaError || (e as Error)?.name === "QuotaError")
      return this.premium
        ? t("Espace insuffisant sur l’iPhone.")
        : t("Limite gratuite de 500 Mo atteinte. Archivez et exportez d’anciennes dépenses puis supprimez l’archive, ou passez à l’abonnement (stockage illimité).");
    return e instanceof Error ? e.message : t("Opération impossible.");
  }
  nav(v: string) {
    this.view = v;
    this.message = "";
    this.err = "";
    this.search.set("");
    window.scrollTo(0, 0);
  }
  close() {
    if (this.busy) return;
    this.scanSeq++;
    this.scanBusy = false;
    this.modal = "";
    this.err = "";
    this.large = "";
  }
  @HostListener("document:keydown.escape") esc() {
    if (this.large) this.large = "";
    else this.close();
  }
  async entry(r?: Note) {
    this.scanSeq++;
    this.scanBusy = false;
    this.err = "";
    this.scanText = "";
    this.images = [];
    this.imagesChanged = false;
    this.form = empty();
    this.editing = !!r;
    this.confirmRemove = false;
    this.modal = "entry";
    if (!r) {
      this.draft.update((f) => ({ ...f, id: crypto.randomUUID() }));
      return;
    }
    this.busy = true;
    try {
      this.images = (await this.vault.pictures(r.id)).map(toUrl);
      this.form = { id: r.id, day: r.day, merchant: r.merchant, category: r.category, memo: r.memo, gross: (r.gross / 100).toFixed(2), vat: (r.vat / 100).toFixed(2) };
    } catch (e) {
      this.modal = "";
      this.message = this.failure(e);
    } finally {
      this.busy = false;
      this.cd.markForCheck();
    }
  }
  dropImage(i: number) {
    this.images.splice(i, 1);
    this.imagesChanged = true;
  }
  canScan = canScan();
  theme = signal<"auto" | "light" | "dark">(((): "auto" | "light" | "dark" => { try { const v = localStorage.getItem("app.theme"); return v === "light" || v === "dark" ? v : "auto"; } catch { return "auto"; } })());
  themeOptions: { id: "auto" | "light" | "dark"; icon: string; label: string; hint: string }[] = [
    { id: "light", icon: "sun", label: "Jour", hint: "Fond clair" },
    { id: "dark", icon: "moon", label: "Nuit", hint: "Fond sombre, plus doux le soir" },
    { id: "auto", icon: "contrast", label: "Auto", hint: "Suit les réglages de l’iPhone" },
  ];
  setTheme(v: "auto" | "light" | "dark") {
    this.theme.set(v);
    try { localStorage.setItem("app.theme", v); } catch { /* ignoré */ }
    this.applyTheme();
  }
  private applyTheme() {
    const r = document.documentElement;
    if (this.theme() === "auto") r.removeAttribute("data-theme");
    else r.setAttribute("data-theme", this.theme());
  }
  selected = signal<ReadonlySet<string>>(new Set());
  toggle(id: string) {
    this.selected.update((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  }
  clearSelection() { this.selected.set(new Set()); }
  /** ZIP de PDF (un par dépense) pour les dépenses cochées. */
  exportSelection() {
    const ids = this.selected();
    const list = this.filtered().filter((r) => ids.has(r.id));
    if (!list.length || this.exporting) return;
    return this.task(async () => {
      const res = await exportPdfZip(this.vault, this.fs, list, "selection", this.pdfOf, new Date(), this.nameStyle());
      await shareFile(this.fs, res.path, t("Notes de frais {p}", { p: "" }).trim());
      this.clearSelection();
      return t("{n} PDF créés dans un ZIP ({mb} Mo).", { n: res.notes, mb: megabytes(res.bytes) });
    });
  }
  async files(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = "";
    if (this.scanBusy) return;
    const blobs: Blob[] = [];
    try {
      for (const f of files) {
        const isPdf = f.type === "application/pdf" || /\.pdf$/i.test((f as File).name ?? "");
        if (isPdf) blobs.push(...(await pdfToJpegs(f, Math.max(1, 8 - this.images.length - blobs.length))));
        else blobs.push(f);
      }
    } catch {
      this.err = t("PDF illisible ou protégé.");
      this.cd.markForCheck();
      return;
    }
    await this.ingest(blobs);
  }
  async scan() {
    if (this.scanBusy) return;
    try {
      const pages = await scanPages(Math.max(1, 8 - this.images.length));
      await this.ingest(pages);
    } catch (e) {
      this.scanText = "";
      this.err = String((e as Error)?.message ?? e);
      this.cd.markForCheck();
    }
  }
  /** Ajoute les pages, lit le texte localement et pré-remplit les champs encore vides. */
  async ingest(files: Blob[]) {
    if (!files.length || this.scanBusy) return;
    if (files.length + this.images.length > 8) {
      this.err = t("Maximum huit pages par dépense.");
      return;
    }
    const seq = ++this.scanSeq;
    this.scanBusy = true;
    this.err = "";
    try {
      const imgs = [];
      for (const f of files) {
        const img = await picture(f);
        if (seq !== this.scanSeq) return;
        imgs.push(img);
        this.images.push(img);
        this.imagesChanged = true;
        this.cd.markForCheck();
      }
      this.scanText = t("Lecture du justificatif…");
      this.cd.markForCheck();
      for (const img of imgs) {
        const lines = await readLines(img, (p) => {
          if (seq === this.scanSeq) { this.scanText = t("Lecture OCR · {p} %", { p }); this.cd.markForCheck(); }
        });
        if (seq !== this.scanSeq) return;
        const found = extract(lines);
        for (const key of ["merchant", "day", "category", "gross", "vat"] as const)
          if (!this.form[key] && found[key]) this.draft.update((f) => ({ ...f, [key]: found[key] }));
      }
      this.scanText = t("Lecture terminée. Vérifiez les champs avant l’enregistrement.");
    } catch {
      if (seq === this.scanSeq)
        this.scanText = this.images.length
          ? t("Vérifiez les données ou complétez-les manuellement.")
          : t("Image illisible. Importez une photo JPEG ou PNG.");
    } finally {
      if (seq === this.scanSeq) this.scanBusy = false;
      this.cd.markForCheck();
    }
  }
  async save() {
    const gross = cents(this.form.gross),
      vat = cents(this.form.vat);
    if (this.fields().invalid() || !this.images.length || !(gross > 0 && vat >= 0 && vat <= gross)) {
      this.err = t("Ajoutez un justificatif et vérifiez les montants TTC et TVA.");
      return;
    }
    this.busy = true;
    this.err = "";
    try {
      await this.vault.save(
        { id: this.form.id, day: this.form.day, merchant: this.form.merchant.trim(), category: this.form.category, gross, vat, memo: this.form.memo },
        this.imagesChanged || !this.editing ? this.images.map(fromUrl) : undefined,
      );
      this.month.set(this.form.day.slice(0, 7));
      this.cat.set("");
      this.search.set("");
      await this.reload();
      this.modal = "";
      this.message = t("Dépense enregistrée.");
    } catch (e) {
      this.err = this.failure(e);
    } finally {
      this.busy = false;
      this.cd.markForCheck();
    }
  }
  async remove() {
    if (!this.editing || this.busy) return;
    this.busy = true;
    this.err = "";
    try {
      await this.vault.remove(this.form.id);
      await this.reload();
      this.modal = "";
      this.message = t("Dépense supprimée de cet appareil.");
    } catch (e) {
      this.err = this.failure(e);
    } finally {
      this.busy = false;
      this.confirmRemove = false;
      this.cd.markForCheck();
    }
  }

  /** Exécute une action longue en affichant le résultat (ou l'erreur) dans le bandeau. */
  private async task(work: () => Promise<string | void>) {
    this.storageBusy = true;
    this.message = "";
    try {
      const done = await work();
      await this.reload();
      if (done) this.message = done;
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.storageBusy = false;
      this.cd.markForCheck();
    }
  }
  private where = "Fichiers > Sur mon iPhone > Outlay > Exports";

  // ----- archives -----
  archiveYear() {
    const y = this.yearToArchive;
    if (!/^\d{4}$/.test(y)) return;
    return this.task(async () => {
      const n = await this.vault.archive(y, `${y}-01-01`, `${y}-12-31`);
      this.yearToArchive = "";
      return t("{n} dépense(s) placée(s) dans l’archive « {y} ». Elles comptent toujours dans votre espace tant que vous ne les supprimez pas.", { n, y });
    });
  }
  async showArchive(name: string) {
    this.openArchive = name;
    this.archiveRows = await this.vault.listArchived(name);
    this.cd.markForCheck();
  }
  exportArchive(name: string) {
    return this.task(async () => {
      const res = await exportZip(this.vault, this.fs, await this.vault.listArchived(name), "Archive-" + name);
      this.exported.add(name);
      await shareFile(this.fs, res.path, t("Archive Outlay {name}", { name }));
      return t("Export créé ({mb} Mo). Enregistrez-le dans Fichiers ou iCloud Drive ; copie aussi dans {where}.", { mb: megabytes(res.bytes), where: this.where });
    });
  }
  exportEverything() {
    return this.task(async () => {
      const res = await exportZip(this.vault, this.fs, await this.vault.all(), "Tout");
      await shareFile(this.fs, res.path, t("Sauvegarde Outlay"));
      return t("Sauvegarde complète créée ({mb} Mo).", { mb: megabytes(res.bytes) });
    });
  }
  unarchive(name: string) {
    return this.task(async () => {
      const n = await this.vault.unarchive(name);
      if (this.openArchive === name) this.openArchive = "";
      return t("{n} dépense(s) remises dans votre carnet.", { n });
    });
  }
  deleteArchive(name: string) {
    return this.task(async () => {
      const n = await this.vault.deleteArchive(name);
      this.confirmDelete = "";
      this.exported.delete(name);
      if (this.openArchive === name) this.openArchive = "";
      return t("Archive « {name} » supprimée ({n} dépense(s)). Espace libéré.", { name, n });
    });
  }
  async restore(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    await this.task(async () => {
      const n = await restoreFromFile(this.vault, this.fs, file);
      return t("{n} dépense(s) restaurée(s). Les dépenses déjà présentes ont été remplacées par celles du fichier.", { n });
    });
  }
  wipeDevice() {
    return this.task(async () => {
      await this.vault.removeAll();
      this.confirmWipe = false;
      return t("Toutes les dépenses et archives de cet appareil ont été effacées.");
    });
  }
  clearExports() {
    return this.task(async () => {
      await this.fs.remove("Exports");
      this.confirmExports = false;
      return t("Dossier Exports vidé. Les copies déjà enregistrées ailleurs ne sont pas touchées.");
    });
  }

  // ----- exports de la période affichée -----
  periodLabel = (p: string) => (/^\d{4}$/.test(p) ? t("Année {y}", { y: p }) : monthLabel(p));
  private periodName() {
    return this.periodLabel(this.month()) + " · " + (this.cat() ? t(this.cat()) : t("Toutes catégories"));
  }
  private pdfOf = async (n: Note, pics: Uint8Array[]) => expensePdf(n, pics.map(toUrl));
  /** ZIP de PDF : un PDF par note de la période affichée (mois ou année), nommé date_catégorie_montant-en-lettres. */
  pdfZip() {
    if (!this.filtered().length || this.exporting) return;
    return this.task(async () => {
      const res = await exportPdfZip(this.vault, this.fs, [...this.filtered()], this.month(), this.pdfOf, new Date(), this.nameStyle());
      await shareFile(this.fs, res.path, t("Notes de frais {p}", { p: this.periodLabel(this.month()) }));
      return t("{n} PDF créés dans un ZIP ({mb} Mo).", { n: res.notes, mb: megabytes(res.bytes) });
    });
  }
  /** PDF de la note ouverte dans la fenêtre de saisie. */
  async pdfOne() {
    if (!this.editing || this.busy) return;
    const n = (await this.vault.all()).find((x) => x.id === this.form.id);
    if (!n) { this.err = t("Enregistrez d’abord la dépense."); return; }
    await this.exportRow(n);
  }
  /** Bouton « exporter » d'une dépense : crée son PDF (le justificatif seul) et ouvre la feuille de partage iOS. */
  async exportRow(n: Expense) {
    if (this.busy || this.exporting) return;
    this.exporting = true;
    this.err = "";
    try {
      const file = pdfName(n, this.nameStyle());
      const note = (await this.vault.all()).find((x) => x.id === n.id) ?? (n as Note);
      await this.fs.write("Exports/" + file, await this.pdfOf(note, await this.vault.pictures(n.id)));
      await shareFile(this.fs, "Exports/" + file, file);
    } catch (e) {
      this.err = this.failure(e);
    } finally {
      this.exporting = false;
      this.cd.markForCheck();
    }
  }
  private async output(file: string, bytes: Uint8Array) {
    await this.fs.write("Exports/" + file, bytes);
    await shareFile(this.fs, "Exports/" + file, file);
  }
  async pdf() {
    if (!this.filtered().length || this.exporting) return;
    this.exporting = true;
    this.message = "";
    try {
      const r = await report([...this.filtered()], this.periodName(), "Mon carnet", async (id) => (await this.vault.pictures(id)).map(toUrl));
      await this.output(r.name, r.bytes);
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.exporting = false;
      this.cd.markForCheck();
    }
  }
  async csvFile() {
    if (!this.filtered().length || this.exporting) return;
    this.exporting = true;
    this.message = "";
    try {
      await this.output(`Outlay-${this.month() || "tous"}.csv`, new TextEncoder().encode(csv([...this.filtered()])));
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.exporting = false;
      this.cd.markForCheck();
    }
  }
  zipPeriod() {
    if (!this.filtered().length || this.exporting) return;
    return this.task(async () => {
      const res = await exportZip(this.vault, this.fs, [...this.filtered()], this.month() || "Tout");
      await shareFile(this.fs, res.path, t("Export Outlay"));
      return t("Export créé ({mb} Mo) : restaurable depuis Réglages.", { mb: megabytes(res.bytes) });
    });
  }

  // ----- abonnement et confidentialité -----
  private async applyPremium(change: () => Promise<boolean>, yes: string, no: string) {
    this.storageBusy = true;
    this.message = "";
    try {
      this.premium = await change();
      this.message = this.premium ? yes : no;
      this.syncAds();
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.storageBusy = false;
      this.cd.markForCheck();
    }
  }
  subscribe() {
    return this.applyPremium(() => this.billing.purchase(), t("Merci ! Stockage illimité activé, sans publicité."), t("Achat annulé."));
  }
  restorePurchases() {
    return this.applyPremium(() => this.billing.restore(), t("Abonnement retrouvé : stockage illimité activé."), t("Aucun abonnement actif trouvé pour ce compte Apple."));
  }
  manageSubscription() {
    return this.billing.manage().catch((e) => { this.message = this.failure(e); this.cd.markForCheck(); });
  }
  adChoices() {
    return this.ads.privacyChoices().catch(() => { this.message = t("Choix de confidentialité indisponible pour le moment."); this.cd.markForCheck(); });
  }
  privacyUrl() { return openUrl(CONFIG.legal.privacy); }
  termsUrl() { return openUrl(CONFIG.legal.terms); }
}
bootstrapApplication(App);
