// Traduction français / anglais. Les clés sont les textes français (repli automatique si une clé manque).
import { signal } from "@angular/core";
import { EN } from "./i18n-en";

export type Lang = "fr" | "en";
const STORE = "app.lang";

function initial(): Lang {
  if (typeof window === "undefined") return "fr"; // tests et outils : français
  try {
    const v = localStorage.getItem(STORE);
    if (v === "fr" || v === "en") return v;
  } catch { /* stockage indisponible */ }
  return /^en/i.test(navigator.language || "") ? "en" : "fr";
}

export const lang = signal<Lang>(initial());

export function setLang(l: Lang) {
  lang.set(l);
  try { localStorage.setItem(STORE, l); } catch { /* ignoré */ }
  if (typeof document !== "undefined") document.documentElement.lang = l;
}

/** Traduit `key` et remplace les {paramètres}. */
export function t(key: string, params?: Record<string, string | number>): string {
  let s = lang() === "en" ? (EN[key] ?? key) : key;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
  return s;
}

/** Code de langue pour Intl (nombres, dates). */
export const locale = () => (lang() === "en" ? "en-GB" : "fr-FR");
