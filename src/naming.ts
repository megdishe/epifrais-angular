// Noms de fichiers des exports : date de la dépense, catégorie, montant arrondi à l'euro en lettres.
// Module pur (aucun accès au navigateur) : testé sous Node.
const UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const TENS = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"];

/** 0 à 99. `final` : le nombre se termine ici (quatre-vingts prend alors un s). */
function below100(n: number, final: boolean): string {
  if (n < 20) return UNITS[n];
  const t = Math.floor(n / 10), u = n % 10;
  if (t === 7 || t === 9) {
    const base = t === 7 ? "soixante" : "quatre-vingt";
    const rest = 10 + u;
    if (t === 7) return base + (u === 1 ? " et " : "-") + UNITS[rest];
    return base + "-" + UNITS[rest];
  }
  if (t === 8) return u === 0 ? (final ? "quatre-vingts" : "quatre-vingt") : "quatre-vingt-" + UNITS[u];
  if (u === 0) return TENS[t];
  return TENS[t] + (u === 1 ? " et " : "-") + UNITS[u];
}
/** 0 à 999. */
function below1000(n: number, final: boolean): string {
  const h = Math.floor(n / 100), r = n % 100;
  if (h === 0) return below100(r, final);
  const head = h === 1 ? "cent" : UNITS[h] + " cent" + (r === 0 && final ? "s" : "");
  return r === 0 ? head : head + " " + below100(r, final);
}

/** Entier de 0 à 999 999 999 en lettres (orthographe usuelle, sans traits d'union superflus). */
export function words(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) throw new RangeError("Montant hors limites.");
  if (n === 0) return "zéro";
  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  if (millions) parts.push(below1000(millions, false) + " million" + (millions > 1 ? "s" : ""));
  if (thousands) parts.push(thousands === 1 ? "mille" : below1000(thousands, false) + " mille");
  if (rest) parts.push(below1000(rest, true));
  return parts.join(" ");
}

/** Montant en centimes arrondi à l'euro (0,50 € arrondi vers le haut), en lettres, avec « euro(s) ». */
export function euroWords(cents: number): string {
  const e = Math.round(cents / 100);
  if (e >= 1_000_000 && e % 1_000_000 === 0) return words(e) + " d'euros";
  return words(e) + (e > 1 ? " euros" : " euro");
}

const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "-").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export interface Named { day: string; category: string; gross: number }
/** « letters » : douze-euros (défaut) ; « digits » : 12EUR. */
export type AmountStyle = "letters" | "digits";

/** Montant arrondi à l'euro (demi vers le haut) : 113,15 € → 113 ; 0,50 € → 1. */
export const roundEuros = (cents: number) => Math.round(cents / 100);

/** Ex. « 2026-03-12_Restauration_treize-euros.pdf » ou « 2026-03-12_Restauration_13EUR.pdf ». */
export function pdfName(n: Named, style: AmountStyle = "letters"): string {
  const amount = style === "digits" ? `${roundEuros(n.gross)}EUR` : slug(euroWords(n.gross));
  return `${n.day}_${slug(n.category) || "Autres"}_${amount}.pdf`;
}

/** Noms uniques dans un même dossier : quand plusieurs notes partagent le même nom, chacune reçoit -1, -2, -3… */
export function uniqueNames(list: Named[], style: AmountStyle = "letters"): string[] {
  const bases = list.map((n) => pdfName(n, style));
  const total = new Map<string, number>();
  for (const b of bases) total.set(b, (total.get(b) ?? 0) + 1);
  const seen = new Map<string, number>();
  return bases.map((b) => {
    if (total.get(b) === 1) return b;
    const k = (seen.get(b) ?? 0) + 1;
    seen.set(b, k);
    return b.replace(/\.pdf$/, `-${k}.pdf`);
  });
}

/** Libellé de période : « 2026 » (année) ou « 2026-03 » (mois) ; sinon « Tout ». */
export const periodSlug = (p: string) => (/^\d{4}(-\d{2})?$/.test(p) ? p : p === "selection" ? "Selection" : "Tout");
