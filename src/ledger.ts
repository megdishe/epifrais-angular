export interface Expense {
  id: string;
  day: string;
  merchant: string;
  category: string;
  gross: number;
  vat: number;
  memo: string;
}
export const cats = [
  "Restauration",
  "Transport",
  "Hébergement",
  "Fournitures",
  "Télécommunications",
  "Bureau",
  "Autres",
];
export const icons = [
  "restaurant",
  "train",
  "bed",
  "bag",
  "wifi",
  "building",
  "grid",
];
export const euros = (n: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(
    n / 100,
  );
export const megabytes = (n: number) =>
  (n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: n < 1e7 ? 1 : 0 });
export const iso = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export const monthLabel = (s: string) =>
  s
    ? new Date(s + "-15T12:00").toLocaleDateString("fr-FR", {
        month: "long",
        year: "numeric",
      })
    : "Tous les mois";
export const dateLabel = (s: string) => s.split("-").reverse().join("/");
export const cents = (s: string) =>
  /^\d{1,7}([.,]\d{1,2})?$/.test(s.trim())
    ? Math.round(Number(s.trim().replace(",", ".")) * 100)
    : NaN;
export async function picture(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let scale = Math.min(1, 2700 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    for (let i = 0; i < 5; i++) {
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL("image/jpeg", 0.9);
      if (data.length <= 1500000) return data;
      scale *= 0.8;
    }
    throw Error("Image trop volumineuse.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function extract(raw: string) {
  const lines = raw
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
    dt = raw.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](20\d\d|\d\d)\b/);
  const money = (s: string) =>
    (s || "")
      .replace(/\d+(?:[,.]\d+)?\s*%/g, "")
      .match(/(?:\d{1,3}(?:[ \u202f]\d{3})+|\d+)[,.]\d{2}\b/g)
      ?.at(-1)
      ?.replace(/\s/g, "") || "";
  const total =
    lines.findLast((s) =>
      /total\s*(ttc|à payer)|net\s*[àa]\s*payer|montant\s*ttc/i.test(s),
    ) || lines.findLast((s) => /^total\b/i.test(s) && !/ht|tva/i.test(s));
  const taxes = lines.filter((s) => /\btva\b/i.test(s) && money(s)),
    tax =
      taxes.findLast((s) => /total|dont/i.test(s)) ||
      (taxes.length === 1 ? taxes[0] : "");
  const rules = [
    /restaurant|brasserie|bistro|menu|café|repas/i,
    /sncf|taxi|péage|parking|ratp/i,
    /hôtel|hotel|nuitée/i,
    /papeterie|fourniture/i,
    /télécom|internet|mobile/i,
    /loyer|bureau/i,
  ];
  return {
    merchant: lines.find((s) => /[a-zÀ-ÿ]{2}/i.test(s))?.slice(0, 100) || "",
    day: dt
      ? (dt[3].length === 2 ? "20" : "") +
        dt[3] +
        "-" +
        dt[2].padStart(2, "0") +
        "-" +
        dt[1].padStart(2, "0")
      : "",
    category: cats[rules.findIndex((r) => r.test(raw))] || "",
    gross: money(total || ""),
    vat: money(tax || ""),
  };
}
export async function report(
  list: Expense[],
  title: string,
  name: string,
  photosOf: (id: string) => Promise<string[]>,
): Promise<{ name: string; bytes: Uint8Array }> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ compress: true });
  const txt = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");
  const amount = (n: number) => txt(euros(n));
  const text = (s: string, x: number, y: number, right = false) =>
    doc.text(txt(s), x, y, { align: right ? "right" : "left" });
  const head = (s: string) => {
    doc.setFillColor(25, 62, 52);
    doc.rect(0, 0, 210, 39, "F");
    doc.setTextColor(222, 239, 181);
    doc.setFontSize(10);
    text("ÉPIFRAIS  /  " + name.slice(0, 60), 13, 12);
    doc.setTextColor(255);
    doc.setFontSize(21);
    text(s, 13, 26);
    doc.setTextColor(27, 52, 44);
    doc.setFontSize(10);
    text(title, 13, 49);
  };
  function heading() {
    head("Relevé de dépenses");
    doc.setFontSize(9);
    ["Réf.", "Date", "Fournisseur / catégorie", "HT", "TVA", "TTC"].forEach(
      (s, i) => text(s, [13, 23, 48, 148, 171, 197][i], 61, i > 2),
    );
  }
  heading();
  let y = 71;
  let g = 0,
    v = 0;
  for (const [i, r] of list.entries()) {
    if (y > 262) {
      doc.addPage();
      heading();
      y = 71;
    }
    doc.setFontSize(8);
    text(String(i + 1), 13, y);
    text(dateLabel(r.day), 23, y);
    const nameLines = doc.splitTextToSize(r.merchant, 72) as string[];
    doc.text(nameLines, 48, y);
    const h = nameLines.length * 4;
    text(r.category, 48, y + h);
    text(amount(r.gross - r.vat), 148, y, true);
    text(amount(r.vat), 171, y, true);
    text(amount(r.gross), 197, y, true);
    y += h + 9;
    g += r.gross;
    v += r.vat;
  }
  if (y > 268) {
    doc.addPage();
    heading();
    y = 71;
  }
  doc.setFontSize(10);
  text("TOTAL", 13, y);
  text(amount(g - v), 148, y, true);
  text(amount(v), 171, y, true);
  text(amount(g), 197, y, true);
  for (const [i, r] of list.entries()) {
    const photos = await photosOf(r.id);
    for (const [j, img] of photos.entries()) {
      doc.addPage();
      head("Justificatif " + (i + 1) + " · " + (j + 1) + "/" + photos.length);
      doc.setFontSize(10);
      const details = doc.splitTextToSize(
        r.merchant +
          " · " +
          dateLabel(r.day) +
          " · " +
          amount(r.gross) +
          (r.memo ? " — " + r.memo : ""),
        179,
      );
      doc.text(details, 13, 60);
      const top = 65 + details.length * 4;
      const d = doc.getImageProperties(img),
        k = Math.min(184 / d.width, (280 - top) / d.height);
      doc.addImage(
        img,
        "JPEG",
        (210 - d.width * k) / 2,
        top,
        d.width * k,
        d.height * k,
      );
    }
  }
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    text("Page " + i + " / " + doc.getNumberOfPages(), 197, 290, true);
  }
  return {
    name: "EpiFrais-" + title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") + ".pdf",
    bytes: new Uint8Array(doc.output("arraybuffer")),
  };
}

/** CSV pour tableur français : séparateur « ; », virgule décimale, BOM UTF-8, formules neutralisées. */
export function csv(list: Expense[]): string {
  const cell = (v: string) => {
    const t = /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
    return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const num = (n: number) => (n / 100).toFixed(2).replace(".", ",");
  const rows = list.map((r) => [dateLabel(r.day), r.merchant, r.category, num(r.gross - r.vat), num(r.vat), num(r.gross), r.memo].map(cell).join(";"));
  return "\uFEFF" + ["Date;Fournisseur;Catégorie;HT;TVA;TTC;Objet", ...rows].join("\r\n") + "\r\n";
}

/** PDF d'UNE note de frais : le détail de la dépense, puis une page par photo de justificatif. */
export async function expensePdf(e: Expense, photos: string[], owner = "Mon carnet"): Promise<Uint8Array> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ compress: true });
  const txt = (s: string) => s.replace(/[  ]/g, " ");
  const text = (s: string, x: number, y: number, right = false) => doc.text(txt(s), x, y, { align: right ? "right" : "left" });
  const head = (s: string) => {
    doc.setFillColor(25, 62, 52);
    doc.rect(0, 0, 210, 39, "F");
    doc.setTextColor(222, 239, 181);
    doc.setFontSize(10);
    text("ÉPIFRAIS  /  " + owner.slice(0, 60), 13, 12);
    doc.setTextColor(255);
    doc.setFontSize(21);
    text(s, 13, 26);
    doc.setTextColor(27, 52, 44);
  };
  head("Note de frais");
  const rows: [string, string][] = [
    ["Date de la dépense", dateLabel(e.day)],
    ["Fournisseur", e.merchant],
    ["Catégorie", e.category],
    ["Montant hors taxes", euros(e.gross - e.vat)],
    ["TVA", euros(e.vat)],
    ["Montant TTC", euros(e.gross)],
  ];
  let y = 58;
  doc.setFontSize(11);
  for (const [k, v] of rows) {
    doc.setTextColor(83, 101, 88);
    text(k, 13, y);
    doc.setTextColor(27, 52, 44);
    const lines = doc.splitTextToSize(txt(v), 110) as string[];
    doc.text(lines, 197, y, { align: "right" });
    y += Math.max(1, lines.length) * 5 + 6;
    doc.setDrawColor(203, 210, 196);
    doc.line(13, y - 6, 197, y - 6);
  }
  if (e.memo) {
    doc.setTextColor(83, 101, 88);
    text("Objet professionnel", 13, y);
    doc.setTextColor(27, 52, 44);
    const lines = doc.splitTextToSize(txt(e.memo), 179) as string[];
    doc.text(lines, 13, y + 6);
    y += lines.length * 5 + 12;
  }
  doc.setFontSize(9);
  doc.setTextColor(83, 101, 88);
  text(`${photos.length} justificatif(s) joint(s) · établi avec ÉpiFrais`, 13, y + 4);
  for (const [j, img] of photos.entries()) {
    doc.addPage();
    head("Justificatif " + (j + 1) + "/" + photos.length);
    doc.setFontSize(10);
    doc.setTextColor(27, 52, 44);
    text(e.merchant + " · " + dateLabel(e.day) + " · " + euros(e.gross), 13, 52);
    const d = doc.getImageProperties(img),
      top = 58,
      k = Math.min(184 / d.width, (282 - top) / d.height);
    doc.addImage(img, "JPEG", (210 - d.width * k) / 2, top, d.width * k, d.height * k);
  }
  return new Uint8Array(doc.output("arraybuffer"));
}
