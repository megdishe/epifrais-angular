// Logique pure du consentement (testée sous Node, sans accès au DOM).
export const KEY = "epi-consent";
export const VERSION = 1;
export const DURATION_MS = 180 * 86400000; // 6 mois : le choix est redemandé ensuite
// Cookies posés par les scripts publicitaires sur NOTRE domaine, supprimés au retrait du consentement.
export const AD_COOKIES = ["__gads", "__gpi", "__eoi"];

/** Choix valide et non expiré, sinon null (=> il faut redemander). */
export function parse(raw, now = Date.now()) {
  try {
    const v = JSON.parse(raw);
    if (v && v.v === VERSION && typeof v.ads === "boolean" && Number.isFinite(v.until) && v.until > now)
      return { ads: v.ads, until: v.until };
  } catch { /* absent ou illisible */ }
  return null;
}
export function serialize(ads, now = Date.now()) {
  return JSON.stringify({ v: VERSION, ads: ads === true, at: now, until: now + DURATION_MS });
}
/** Chaînes `document.cookie` qui expirent les cookies publicitaires sur le domaine et ses parents. */
export function expiryCookies(hostname, names = AD_COOKIES) {
  const parts = String(hostname).split(".");
  const domains = [""];
  for (let i = 0; i < parts.length - 1; i++) domains.push("; Domain=" + parts.slice(i).join("."));
  return names.flatMap((n) => domains.map((d) => n + "=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT" + d));
}
