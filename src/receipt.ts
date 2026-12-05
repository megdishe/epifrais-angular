// Extraction des champs d'une note de frais à partir du texte lu sur un ticket ou une facture.
// Module pur et local : aucune requête réseau, aucun service tiers. Français et anglais.
export interface Extracted {
  merchant: string;
  day: string; // AAAA-MM-JJ ou ""
  category: string; // nom canonique (français) ou ""
  gross: string; // « 12,50 » ou ""
  vat: string;
  vatEstimated: boolean; // TVA calculée depuis un taux unique, à vérifier
}

export interface Box { text: string; x: number; y: number; w: number; h: number } // y croît vers le bas

/** Regroupe des morceaux de texte (position dans l'image) en lignes de lecture. */
export function rowsFromBoxes(boxes: Box[]): string[] {
  const sorted = [...boxes].filter((b) => b.text.trim()).sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const rows: Box[][] = [];
  for (const b of sorted) {
    const mid = b.y + b.h / 2;
    const row = rows.find((r) => {
      const top = Math.min(...r.map((q) => q.y)), bottom = Math.max(...r.map((q) => q.y + q.h));
      const h = Math.min(b.h, bottom - top);
      return mid > top + 0.15 * h && mid < bottom - 0.15 * h;
    });
    if (row) row.push(b);
    else rows.push([b]);
  }
  return rows
    .sort((a, b) => Math.min(...a.map((q) => q.y)) - Math.min(...b.map((q) => q.y)))
    .map((r) => r.sort((a, b) => a.x - b.x).map((q) => q.text.trim()).join(" "));
}

// ---------- montants ----------
const AMOUNT = /(?<![\d.,/-])(\d{1,3}(?:[   .]\d{3})+|\d+)\s?[,.]\s?(\d{2})(?!\d|[./-]\d|\s?%)/g;
const toCents = (int: string, dec: string) => Number(int.replace(/[   .]/g, "")) * 100 + Number(dec);
const fmt = (c: number) => (c / 100).toFixed(2).replace(".", ",");

interface Found { cents: number; at: number }
const amounts = (s: string): Found[] => {
  const clean = s.replace(/(?<=\d)[Oo](?=\d|[,.]\d)/g, "0").replace(/(?<=[,.])[Oo](?=\d)/g, "0").replace(/(?<=[,.]\s?\d)[Oo](?![a-z0-9])/gi, "0");
  return [...clean.matchAll(AMOUNT)].map((m) => ({ cents: toCents(m[1], m[2]), at: m.index ?? 0 }));
};

const STRONG = /(net\s*[àa]\s*payer|total\s*(ttc|t\.t\.c|[àa]\s*payer|due|amount|g[ée]n[ée]ral|facture|invoice)|montant\s*(ttc|d[ûu]|[àa]\s*payer|total)|amount\s*due|grand\s*total|balance\s*due|total\s*price|prix\s*total|total\s*eur)/i;
const TOTAL = /\btotal\b/i;
const NOT_TOTAL = /(sous[-\s]?total|sub\s?-?total|total\s*(ht|h\.t|hors)|\bht\b|hors\s*taxe|\btva\b|\bvat\b|\btax\b|taxe|remise|discount|[ée]conomie|rendu|monnaie|\bchange\b|\bpoints?\b|fid[ée]lit|cashback|pourboire|\btip\b|reste|acompte|deposit|consigne|rabais)/i;
const PAY = /(\bcb\b|carte\s*banc|\bcard\b|visa|mastercard|amex|paiement|payment|pay[ée]|\bpaid\b|sans\s*contact|contactless|\btpe\b)/i;

function pickGross(lines: string[]): number | null {
  type C = { score: number; cents: number; line: number };
  const cands: C[] = [];
  const all: number[] = [];
  lines.forEach((ln, i) => {
    const found = amounts(ln);
    found.forEach((f) => { if (!NOT_TOTAL.test(ln) || STRONG.test(ln)) all.push(f.cents); });
    const strong = STRONG.exec(ln);
    const ht = /\bht\b|hors\s*taxe/i.test(ln) && !/ttc/i.test(ln);
    let score = 0;
    if (strong && !ht) score = 100;
    else if (TOTAL.test(ln) && !NOT_TOTAL.test(ln)) score = 70;
    else if (PAY.test(ln) && !NOT_TOTAL.test(ln)) score = 40;
    if (!score) return;
    const kw = strong?.index ?? ln.search(/total|cb|carte|card|visa|mastercard|amex|paiement|payment|pay[ée]|paid|contact|tpe/i);
    let pick = found.find((f) => f.at >= Math.max(0, kw))?.cents ?? found.at(-1)?.cents;
    if (pick === undefined && i + 1 < lines.length && !/[a-zà-ÿ]{3}/i.test(lines[i + 1])) pick = amounts(lines[i + 1])[0]?.cents;
    if (pick !== undefined) cands.push({ score, cents: pick, line: i });
  });
  if (cands.length) {
    const top = Math.max(...cands.map((c) => c.score));
    const best = cands.filter((c) => c.score === top);
    return best.sort((a, b) => b.line - a.line)[0].cents;
  }
  return all.length ? Math.max(...all) : null;
}

// ---------- TVA ----------
const VATLINE = /\b(t\.?v\.?a\.?|vat|sales\s*tax|tax)\b/i;
const rateOf = (s: string) => [...s.matchAll(/(\d{1,2}(?:[,.]\d{1,2})?)\s?%/g)].map((m) => Number(m[1].replace(",", ".")));

function pickVat(lines: string[], gross: number | null): { cents: number; estimated: boolean } | null {
  const cap = gross === null ? Infinity : Math.floor((gross * 20) / 120) + 2; // TVA max à 20 %
  const lineVats: { rate: number | null; cents: number; total: boolean }[] = [];
  const rates = new Set<number>();
  for (const ln of lines) {
    const rs = rateOf(ln);
    if (VATLINE.test(ln)) rs.filter((r) => r > 0 && r <= 25).forEach((r) => rates.add(r));
    if (!VATLINE.test(ln)) continue;
    if (/\bht\b|hors\s*taxe/i.test(ln) && !amounts(ln).length) continue;
    const found = amounts(ln).map((f) => f.cents).filter((c) => c > 0 && c <= cap && c !== gross);
    if (!found.length) continue;
    let v = found[0];
    const r = rs.find((x) => x > 0 && x <= 25);
    if (r && found.length > 1) {
      const sorted = [...found].sort((a, b) => Math.abs(a - ((gross ?? 0) * r) / (100 + r)) - Math.abs(b - ((gross ?? 0) * r) / (100 + r)));
      v = sorted[0];
    }
    lineVats.push({ rate: r ?? null, cents: v, total: /total\s*(de\s*la\s*)?(tva|vat|tax)|(tva|vat|tax)\s*total/i.test(ln) });
  }
  const total = lineVats.find((l) => l.total);
  if (total) return { cents: total.cents, estimated: false };
  if (lineVats.length) {
    const seen = new Set<string>();
    let sum = 0;
    for (const l of lineVats) {
      const key = `${l.rate}|${l.cents}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sum += l.cents;
    }
    if (sum <= cap) return { cents: sum, estimated: false };
    return { cents: lineVats[0].cents, estimated: false };
  }
  if (gross !== null && rates.size === 1) {
    const [r] = [...rates];
    return { cents: Math.round((gross * r) / (100 + r)), estimated: true };
  }
  return null;
}

// ---------- date ----------
const MONTHS: Record<string, number> = {
  janv: 1, janvier: 1, jan: 1, january: 1, fevr: 2, fevrier: 2, feb: 2, february: 2, mars: 3, mar: 3, march: 3, avr: 4, avril: 4, apr: 4, april: 4,
  mai: 5, may: 5, juin: 6, jun: 6, june: 6, juil: 7, juillet: 7, jul: 7, july: 7, aout: 8, aug: 8, august: 8, sept: 9, sep: 9, september: 9,
  oct: 10, october: 10, nov: 11, novembre: 11, november: 11, dec: 12, decembre: 12, december: 12,
};
const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const valid = (y: number, m: number, d: number, today: Date) => {
  if (y < 2000 || m < 1 || m > 12 || d < 1 || d > 31) return "";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return "";
  if (dt.getTime() > today.getTime() + 36 * 3600 * 1000) return "";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};
function pickDay(lines: string[], today: Date): string {
  const found: { day: string; line: number; stale: boolean }[] = [];
  lines.forEach((ln, i) => {
    const s = strip(ln).toLowerCase();
    const stale = /valid|expire|jusqu|until|echeance|due date|avant le/.test(s);
    for (const m of s.matchAll(/(?<!\d)(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(20\d{2}|\d{2})(?!\d)/g)) {
      const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      const day = valid(y, Number(m[2]), Number(m[1]), today);
      if (day) found.push({ day, line: i, stale });
    }
    for (const m of s.matchAll(/(?<!\d)(20\d{2})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)/g)) {
      const day = valid(Number(m[1]), Number(m[2]), Number(m[3]), today);
      if (day) found.push({ day, line: i, stale });
    }
    for (const m of s.matchAll(/(?<!\d)(\d{1,2})(?:er)?\s+([a-z]{3,9})\.?\s+(20\d{2}|\d{2})(?!\d)/g)) {
      const mo = MONTHS[m[2]];
      if (!mo) continue;
      const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      const day = valid(y, mo, Number(m[1]), today);
      if (day) found.push({ day, line: i, stale });
    }
    for (const m of s.matchAll(/\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})(?!\d)/g)) {
      const mo = MONTHS[m[1]];
      if (!mo) continue;
      const day = valid(Number(m[3]), mo, Number(m[2]), today);
      if (day) found.push({ day, line: i, stale });
    }
  });
  const fresh = found.filter((f) => !f.stale);
  return (fresh[0] ?? found[0])?.day ?? "";
}

// ---------- fournisseur ----------
const NOT_MERCHANT = /(ticket|facture|invoice|receipt|re[cç]u|bienvenue|welcome|merci|thank|(?<![a-zà-ÿ])tel(?![a-zà-ÿ])|t[ée]l[ée]phone|siret|siren|\btva\b|\bvat\b|www\.|http|@|caisse|client|commande|order|table\s*\d|copie|duplicata|carte|\bcb\b|total|date|heure|n°|\bno\b|#)/i;
const ADDRESS = /(^\d+[\s,]|\b\d{5}\b|\b(rue|avenue|av\.|bd|boulevard|place|chemin|route|all[ée]e|impasse|quai|cours|street|st\.|road|rd\.|ave\b|zone|za\b|zi\b|centre\s+commercial)\b)/i;
const PHONE = /(\d[\s.-]?){8,}/;

function pickMerchant(lines: string[]): string {
  for (const raw of lines.slice(0, 10)) {
    const ln = raw.replace(/[|_*~=]+/g, " ").replace(/\s{2,}/g, " ").trim();
    const letters = (ln.match(/[a-zà-ÿ]/gi) ?? []).length;
    if (letters < 3 || letters / ln.length < 0.6) continue;
    if (NOT_MERCHANT.test(ln) || ADDRESS.test(ln) || PHONE.test(ln)) continue;
    if (/^\d{1,2}[/.-]\d{1,2}/.test(ln)) continue;
    return ln.slice(0, 100);
  }
  return "";
}

// ---------- catégorie ----------
const RULES: [string, RegExp][] = [
  ["Restauration", /restaurant|brasserie|bistro|pizzeria|boulangerie|p[âa]tisserie|caf[ée]\b|coffee|couvert|addition|serveur|sandwich|kebab|burger|d[ée]jeuner|di[nî]ner|lunch|dinner|\bbar\b|boisson|menu\b|plat du jour|dessert|entr[ée]e|cantine/i],
  ["Transport", /sncf|ouigo|\bter\b|\btgv\b|ratp|navigo|taxi|\buber\b|\bbolt\b|p[ée]age|autoroute|parking|essence|carburant|gazole|diesel|sp95|sp98|\bgpl\b|\bstation\b|air\s*france|easyjet|vol\b|billet|train|location de voiture|\bfuel\b|\bgas\b|\btoll\b|flight|ticket de m[ée]tro/i],
  ["Hébergement", /h[ôo]tel|nuit[ée]e|chambre|airbnb|booking|auberge|hostel|\bnights?\b|\broom\b|taxe de s[ée]jour|check-?in/i],
  ["Fournitures", /papeterie|fourniture|cartouche|bureau vall[ée]e|staples|stationery|supplies|imprimante|ramette|classeur/i],
  ["Télécommunications", /orange|\bsfr\b|bouygues|free mobile|forfait|internet|t[ée]l[ée]com|mobile|abonnement t[ée]l|telecom/i],
  ["Bureau", /loyer|coworking|location de bureau|\brent\b|bureau/i],
];
function pickCategory(text: string): string {
  const scored = RULES.map(([name, re]) => [name, (text.match(new RegExp(re.source, "gi")) ?? []).length] as const).filter(([, n]) => n > 0);
  return scored.sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

export function extract(input: string[] | string, today = new Date()): Extracted {
  const lines = (Array.isArray(input) ? input : input.split("\n")).map((s) => s.replace(/ | /g, " ").trim()).filter(Boolean);
  const grossC = pickGross(lines);
  const vat = pickVat(lines, grossC);
  return {
    merchant: pickMerchant(lines),
    day: pickDay(lines, today),
    category: pickCategory(lines.join("\n")),
    gross: grossC === null ? "" : fmt(grossC),
    vat: vat ? fmt(vat.cents) : "",
    vatEstimated: !!vat?.estimated,
  };
}
