import { t, locale } from "./i18n";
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
  new Intl.NumberFormat(locale(), { style: "currency", currency: "EUR" }).format(
    n / 100,
  );
export const megabytes = (n: number) =>
  (n / 1e6).toLocaleString(locale(), { maximumFractionDigits: n < 1e7 ? 1 : 0 });
export const iso = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export const monthLabel = (s: string) =>
  s
    ? new Date(s + "-15T12:00").toLocaleDateString(locale(), {
        month: "long",
        year: "numeric",
      })
    : t("Tous les mois");
export const dateLabel = (s: string) => s.split("-").reverse().join("/");
export const cents = (s: string) =>
  /^\d{1,7}([.,]\d{1,2})?$/.test(s.trim())
    ? Math.round(Number(s.trim().replace(",", ".")) * 100)
    : NaN;
export async function picture(file: Blob): Promise<string> {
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
    head(t("Relevé de dépenses"));
    doc.setFontSize(9);
    [t("Réf."), t("Date"), t("Fournisseur / catégorie"), t("HT"), t("TVA"), t("TTC")].forEach(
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
    text(t(r.category), 48, y + h);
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
  text(t("TOTAL"), 13, y);
  text(amount(g - v), 148, y, true);
  text(amount(v), 171, y, true);
  text(amount(g), 197, y, true);
  for (const [i, r] of list.entries()) {
    const photos = await photosOf(r.id);
    for (const [j, img] of photos.entries()) {
      doc.addPage();
      head(t("Justificatif") + " " + (i + 1) + " · " + (j + 1) + "/" + photos.length);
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
    text(t("Page") + " " + i + " / " + doc.getNumberOfPages(), 197, 290, true);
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
  const rows = list.map((r) => [dateLabel(r.day), r.merchant, t(r.category), num(r.gross - r.vat), num(r.vat), num(r.gross), r.memo].map(cell).join(";"));
  return "\uFEFF" + [[t("Date"), t("Fournisseur"), t("Catégorie"), t("HT"), t("TVA"), t("TTC"), t("Objet")].join(";"), ...rows].join("\r\n") + "\r\n";
}

/** PDF d'UNE note de frais : le détail de la dépense, puis une page par photo de justificatif. */
/**
 * PDF d'une note : uniquement le justificatif (une page par photo), avec en-tête et pied de page
 * de métadonnées. Aucun tableau, aucune page supplémentaire.
 */
export async function expensePdf(e: Expense, photos: string[], appName = "ÉpiFrais"): Promise<Uint8Array> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ compress: true, format: "a4" });
  const txt = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");
  const W = 210, H = 297, M = 12, HEAD = 20, FOOT = 14;
  doc.setProperties({
    title: `${e.merchant || "Justificatif"} · ${dateLabel(e.day)} · ${euros(e.gross)}`.replace(/[\u202f\u00a0]/g, " "),
    subject: `${t(e.category)} · ${t("TTC")} ${euros(e.gross)} · ${t("TVA")} ${euros(e.vat)}`.replace(/[\u202f\u00a0]/g, " "),
    creator: appName,
    keywords: [e.category, e.day].join(", "),
  });
  const left = [e.merchant || "—", `${dateLabel(e.day)} · ${t(e.category)}`];
  const right = [t("HT") + " " + euros(e.gross - e.vat), "TVA " + euros(e.vat) + "  ·  TTC " + euros(e.gross)];
  const n = Math.max(1, photos.length);
  for (let i = 0; i < n; i++) {
    if (i) doc.addPage();
    // en-tête
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(27, 52, 44);
    doc.text(txt(doc.splitTextToSize(txt(left[0]), 110)[0] as string), M, 12);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(83, 101, 88);
    doc.text(txt(left[1]), M, 17);
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(27, 52, 44);
    doc.text(txt(euros(e.gross)), W - M, 12, { align: "right" });
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(83, 101, 88);
    doc.text(txt(right[0] + "  ·  " + t("TVA") + " " + euros(e.vat)), W - M, 17, { align: "right" });
    doc.setDrawColor(203, 210, 196).setLineWidth(0.3).line(M, HEAD, W - M, HEAD);
    // justificatif
    const img = photos[i];
    if (img) {
      const d = doc.getImageProperties(img);
      const boxW = W - 2 * M, boxH = H - HEAD - FOOT - 8;
      const k = Math.min(boxW / d.width, boxH / d.height);
      doc.addImage(img, "JPEG", (W - d.width * k) / 2, HEAD + 4, d.width * k, d.height * k);
    }
    // pied de page
    doc.setDrawColor(203, 210, 196).line(M, H - FOOT, W - M, H - FOOT);
    doc.setFontSize(8).setTextColor(83, 101, 88);
    doc.text(txt(e.memo ? doc.splitTextToSize(txt(e.memo), 140)[0] as string : appName), M, H - 7);
    doc.text(`${i + 1} / ${n}`, W - M, H - 7, { align: "right" });
  }
  return new Uint8Array(doc.output("arraybuffer"));
}
