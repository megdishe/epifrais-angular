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
import * as store from "./store";
import {
  cats,
  icons,
  User,
  Expense,
  euros,
  megabytes,
  iso,
  monthLabel,
  dateLabel,
  cents,
  call,
  picture,
  extract,
  report,
} from "./ledger";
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
type OCRClient = Pick<typeof import("tesseract.js"), "createWorker">;
let ocrClient: Promise<OCRClient> | undefined;
function loadOCR(): Promise<OCRClient> {
  if (ocrClient) return ocrClient;
  ocrClient = new Promise<OCRClient>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/ocr/client.js";
    script.onload = () => {
      const client = (window as Window & { Tesseract?: OCRClient }).Tesseract;
      if (client?.createWorker) resolve(client);
      else reject(new Error("Le moteur OCR est indisponible."));
    };
    script.onerror = () => reject(new Error("Chargement du moteur OCR impossible."));
    document.head.appendChild(script);
  }).catch((error) => { ocrClient = undefined; throw error; });
  return ocrClient;
}
@Component({
  selector: "epi-app",
  standalone: true,
  imports: [FormsModule, FormField, Icon],
  templateUrl: "./app.html",
})
class App {
  cats = cats;
  icons = icons;
  euros = euros;
  dateLabel = dateLabel;
  monthLabel = monthLabel;
  user: User | null = null;
  rows = signal<Expense[]>([]);
  month = signal(today.slice(0, 7));
  cat = signal("");
  search = signal("");
  view = "overview";
  modal = "";
  authMode = "login";
  resume = "";
  message = "";
  err = "";
  status = "";
  loading = false;
  busy = false;
  scanBusy = false;
  exporting = false;
  pendingDelete = false;
  editing = false;
  confirmRemove = false;
  device: store.StoreStatus | null = null;
  deviceError = "";
  installed = true;
  ios = false;
  legacy = 0;
  confirmWipe = false;
  storageBusy = false;
  providers: string[] = [];
  readonly socials = ["google", "apple"];
  payments = false;
  sponsor: { name: string; url: string } | null = null;
  readonly draft = signal(empty());
  readonly fields = signalForm(this.draft, (p) => {
    required(p.merchant);
    required(p.day);
    required(p.category);
    required(p.gross);
    required(p.vat);
  });
  private cd = inject(ChangeDetectorRef);
  get form() {
    return this.draft();
  }
  set form(v: ReturnType<typeof empty>) {
    this.draft.set(v);
  }
  images: string[] = [];
  large = "";
  login = "";
  pass = "";
  name = "";
  scanText = "";
  scanSeq = 0;
  get months() {
    return [
      ...new Set([
        today.slice(0, 7),
        this.month(),
        ...this.rows().map((r) => r.day.slice(0, 7)),
      ]),
    ]
      .filter(Boolean)
      .sort()
      .reverse();
  }
  readonly filtered = computed(() =>
    this.rows().filter(
      (r) =>
        (!this.month() || r.day.startsWith(this.month())) &&
        (!this.cat() || r.category === this.cat()) &&
        (!this.search() ||
          (r.merchant + " " + r.memo)
            .toLocaleLowerCase()
            .includes(this.search().toLocaleLowerCase())),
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
        sum: this.filtered()
          .filter((r) => r.category === name)
          .reduce((s, r) => s + r.gross, 0),
      }))
      .filter((c) => c.n)
      .sort((a, b) => b.sum - a.sum);
  }
  get label() {
    return this.view === "overview"
      ? "Tableau de bord"
      : this.view === "expenses"
        ? "Mes dépenses"
        : this.view === "exports"
          ? "Exports PDF"
          : "Mon compte";
  }
  async ngOnInit() {
    this.ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    this.installed =
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
      matchMedia("(display-mode: standalone)").matches;
    await this.reload();
    const query = new URLSearchParams(location.search);
    if (query.has("auth")) {
      this.auth();
      if (query.get("auth") === "retry") this.err = "Connexion interrompue. Réessayez ou utilisez votre identifiant.";
      history.replaceState(null, "", "/?carnet=1");
      this.cd.markForCheck();
    } else if (query.get("action") === "scanner") {
      await this.entry();
      this.cd.markForCheck();
    } else if (query.has("retour") || query.get("action") === "formule") {
      this.view = "account";
      history.replaceState(null, "", "/");
      this.cd.markForCheck();
    }
  }
  async reload() {
    this.loading = true;
    try {
      const me = await call<{
        user: User | null;
        providers: string[];
        payments: boolean;
        sponsor: { name: string; url: string } | null;
      }>("me");
      this.user = me.user;
      this.providers = me.providers || [];
      this.payments = me.payments;
      this.sponsor = me.sponsor;
      this.name = this.user?.name || "";
    } catch (e) {
      this.message = this.failure(e);
    }
    try {
      this.rows.set(await store.listExpenses());
      this.device = await store.status();
      this.deviceError = "";
    } catch (e) {
      this.deviceError = this.failure(e);
    }
    try {
      // Notes enregistrées sur le serveur avant le passage au stockage sur l'appareil.
      this.legacy = this.user ? (await call<Expense[]>("expenses")).length : 0;
    } catch {
      this.legacy = 0;
    } finally {
      this.loading = false;
      this.cd.markForCheck();
    }
  }
  failure(e: unknown) {
    return e instanceof Error ? e.message : "Opération impossible.";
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
  auth(mode = "login", resume = "") {
    this.authMode = mode;
    this.resume = resume;
    this.err = "";
    this.pass = "";
    this.modal = "auth";
  }
  async submitAuth() {
    this.busy = true;
    this.err = "";
    try {
      await call(this.authMode === "login" ? "login" : "register", "POST", {
        login: this.login,
        password: this.pass,
        name: this.name,
      });
      this.pass = "";
      await this.reload();
      this.modal = this.resume;
      this.resume = "";
    } catch (e) {
      this.err = this.failure(e);
    } finally {
      this.busy = false;
      this.cd.markForCheck();
    }
  }
  async entry(r?: Expense) {
    this.scanSeq++;
    this.scanBusy = false;
    this.err = "";
    this.scanText = "";
    this.images = [];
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
      this.images = await store.getPictures(r.id);
      this.form = {
        ...r,
        gross: (r.gross / 100).toFixed(2),
        vat: (r.vat / 100).toFixed(2),
      };
    } catch (e) {
      this.modal = "";
      this.message = this.failure(e);
    } finally {
      this.busy = false;
      this.cd.markForCheck();
    }
  }
  async files(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = "";
    if (!files.length || this.scanBusy) return;
    if (files.length + this.images.length > 8) {
      this.err = "Maximum huit pages par dépense.";
      return;
    }
    const seq = ++this.scanSeq;
    this.scanBusy = true;
    this.err = "";
    let worker: import("tesseract.js").Worker | undefined;
    try {
      const imgs = [];
      for (const f of files) {
        const img = await picture(f);
        if (seq !== this.scanSeq) return;
        imgs.push(img);
        this.images.push(img);
        this.cd.markForCheck();
      }
      this.scanText = "Lecture du justificatif…";
      const { createWorker } = await loadOCR();
      worker = await createWorker("fra", 1, {
        workerPath: "/ocr/worker.js",
        corePath: "/ocr/core.js",
        langPath: "/ocr",
        workerBlobURL: false,
        logger: (m) => {
          if (seq === this.scanSeq && m.status === "recognizing text")
            this.scanText =
              "Lecture OCR · " + Math.round(100 * m.progress) + " %";
          this.cd.markForCheck();
        },
      });
      for (const img of imgs) {
        if (seq !== this.scanSeq) return;
        const { data } = await worker.recognize(img);
        if (seq !== this.scanSeq) return;
        const vals = extract(data.text);
        for (const key of Object.keys(vals) as (keyof typeof vals)[])
          if (!this.form[key] && vals[key])
            this.draft.update((f) => ({ ...f, [key]: vals[key] }));
      }
      this.scanText =
        "Lecture terminée. Vérifiez les champs avant l’enregistrement.";
    } catch {
      if (seq === this.scanSeq)
        this.scanText = this.images.length
          ? "Vérifiez les données ou complétez-les manuellement."
          : "Image illisible. Importez une photo JPEG ou PNG.";
    } finally {
      if (worker) await worker.terminate();
      if (seq === this.scanSeq) this.scanBusy = false;
      this.cd.markForCheck();
    }
  }
  async save() {
    const gross = cents(this.form.gross),
      vat = cents(this.form.vat);
    if (
      this.fields().invalid() ||
      !this.images.length ||
      !(gross > 0 && vat >= 0 && vat <= gross)
    ) {
      this.err = "Ajoutez un justificatif et vérifiez les montants TTC et TVA.";
      return;
    }
    this.busy = true;
    this.err = "";
    try {
      await store.saveExpense(
        {
          id: this.form.id,
          day: this.form.day,
          merchant: this.form.merchant.trim(),
          category: this.form.category,
          gross,
          vat,
          memo: this.form.memo,
        },
        this.images,
      );
      this.month.set(this.form.day.slice(0, 7));
      this.cat.set("");
      this.search.set("");
      await this.reload();
      this.modal = "";
      this.message = "Dépense enregistrée.";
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
      await store.removeExpense(this.form.id);
      await this.reload();
      this.modal = "";
      this.message = "Dépense supprimée de cet appareil.";
    } catch (e) {
      this.err = this.failure(e);
    } finally {
      this.busy = false;
      this.confirmRemove = false;
      this.cd.markForCheck();
    }
  }
  async allowStorage() {
    this.storageBusy = true;
    this.message = "";
    try {
      const granted = await store.requestPersistence();
      await this.reload();
      this.message =
        granted === null
          ? "Ce navigateur ne propose pas la protection du stockage. Faites des sauvegardes régulières."
          : granted
            ? "Stockage protégé : le navigateur ne supprimera pas vos justificatifs de lui-même."
            : "Le navigateur n’a pas accordé la protection. Ajoutez ÉpiFrais à l’écran d’accueil et faites des sauvegardes régulières.";
    } finally {
      this.storageBusy = false;
      this.cd.markForCheck();
    }
  }
  async saveBackup() {
    this.storageBusy = true;
    this.message = "";
    try {
      const file = new File([JSON.stringify(await store.backup())], "EpiFrais-sauvegarde-" + today + ".json", { type: "application/json" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: "Sauvegarde ÉpiFrais" });
        } catch (e) {
          if ((e as Error).name === "AbortError") return; // l'utilisateur a refermé la feuille de partage
          throw e;
        }
      } else {
        const url = URL.createObjectURL(file);
        const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
      this.message = "Sauvegarde créée. Rangez-la dans Fichiers ou iCloud Drive.";
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.storageBusy = false;
      this.cd.markForCheck();
    }
  }
  async restoreBackup(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    this.storageBusy = true;
    this.message = "";
    try {
      const n = await store.restore(await file.text());
      await this.reload();
      this.message = n + " dépense(s) restaurée(s) sur cet appareil.";
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.storageBusy = false;
      this.cd.markForCheck();
    }
  }
  async wipeDevice() {
    this.storageBusy = true;
    try {
      await store.removeAll();
      this.confirmWipe = false;
      await this.reload();
      this.message = "Toutes les dépenses de cet appareil ont été effacées.";
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.storageBusy = false;
      this.cd.markForCheck();
    }
  }
  /** Rapatrie sur l'appareil les notes gardées sur le serveur, puis les efface du serveur. */
  async importLegacy() {
    this.storageBusy = true;
    this.message = "";
    try {
      const remote = await call<Expense[]>("expenses");
      for (const r of remote) await store.saveExpense(r, await call<string[]>("expenses/" + r.id));
      const local = new Set((await store.listExpenses()).map((r) => r.id));
      if (!remote.every((r) => local.has(r.id))) throw Error("Copie incomplète : rien n’a été effacé du serveur.");
      await call("expenses", "DELETE"); // seulement après vérification
      await this.reload();
      this.message = remote.length + " dépense(s) rapatriée(s) sur cet appareil et effacée(s) du serveur.";
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.storageBusy = false;
      this.cd.markForCheck();
    }
  }
  megabytes = megabytes;
  async pdf() {
    if (!this.filtered().length || this.exporting) return;
    this.exporting = true;
    this.message = "";
    try {
      await report(
        [...this.filtered()],
        monthLabel(this.month()) + " · " + (this.cat() || "Toutes catégories"),
        this.user?.name || "Mon carnet",
        store.getPictures,
      );
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.exporting = false;
      this.cd.markForCheck();
    }
  }
  async account(action: string) {
    this.busy = true;
    this.message = "";
    try {
      if (action === "logout") await call("logout", "POST");
      if (action === "rename")
        await call("account", "PATCH", { name: this.name });
      if (action === "delete") {
        await call("account", "DELETE", { password: this.pass });
        this.pass = "";
        this.pendingDelete = false;
      }
      if (action === "checkout" || action === "portal") {
        const r = await call<{ url: string }>(action, "POST");
        location.assign(r.url);
        return;
      }
      await this.reload();
      this.message = action === "rename" ? "Nom enregistré." : "";
      if (action !== "rename") {
        this.form = empty();
        this.images = [];
        this.login = "";
        this.nav("overview");
      }
    } catch (e) {
      this.message = this.failure(e);
    } finally {
      this.busy = false;
      this.cd.markForCheck();
    }
  }
}
bootstrapApplication(App);
