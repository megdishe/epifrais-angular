import { t } from "./i18n";
// Abonnement (achat intégré Apple). Aucun serveur : l'état d'abonnement est lu auprès de l'App Store
// via StoreKit. Hors application (navigateur, tests), aucun achat n'est possible.
import { CONFIG } from "./config";

export interface Billing {
  isPremium(): Promise<boolean>;
  price(): Promise<string | null>;
  purchase(): Promise<boolean>;
  restore(): Promise<boolean>;
  manage(): Promise<void>;
}

const CACHE = "epifrais.premium";
const GRACE_MS = 7 * 24 * 3600 * 1000; // hors ligne : on garde le dernier statut connu 7 jours

/** Statut sans achat possible (navigateur de développement). */
export const noBilling: Billing = {
  isPremium: async () => false,
  price: async () => null,
  purchase: async () => { throw new Error(t("L’abonnement est disponible dans l’application iPhone.")); },
  restore: async () => false,
  manage: async () => undefined,
};

export async function nativeBilling(): Promise<Billing> {
  const { NativePurchases, PURCHASE_TYPE } = await import("@capgo/native-purchases");
  const id = CONFIG.subscriptionId;
  const readCache = () => {
    try { const c = JSON.parse(localStorage.getItem(CACHE) ?? "null"); return c && c.premium === true && Date.now() - c.at < GRACE_MS; } catch { return false; }
  };
  const check = async (): Promise<boolean> => {
    try {
      const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS, onlyCurrentEntitlements: true });
      const ok = purchases.some((p) => p.productIdentifier === id && (p.isActive === true || p.subscriptionState === "subscribed" || p.subscriptionState === "inGracePeriod" || p.subscriptionState === "inBillingRetryPeriod"));
      try { localStorage.setItem(CACHE, JSON.stringify({ premium: ok, at: Date.now() })); } catch { /* stockage indisponible */ }
      return ok;
    } catch {
      return readCache(); // App Store injoignable : on ne retire pas l'abonnement d'un abonné hors ligne
    }
  };
  return {
    isPremium: check,
    async price() {
      try { return (await NativePurchases.getProducts({ productIdentifiers: [id], productType: PURCHASE_TYPE.SUBS })).products[0]?.priceString ?? null; }
      catch { return null; }
    },
    async purchase() {
      try { await NativePurchases.purchaseProduct({ productIdentifier: id, productType: PURCHASE_TYPE.SUBS }); }
      catch (e) {
        if (/cancel|annul/i.test(String((e as Error)?.message ?? e))) return false;
        throw new Error(t("L’achat n’a pas pu aboutir. Vous n’avez pas été débité·e ; réessayez plus tard."));
      }
      return check();
    },
    async restore() {
      try { await NativePurchases.restorePurchases(); } catch { throw new Error(t("Restauration impossible pour le moment. Vérifiez votre connexion et votre compte Apple.")); }
      return check();
    },
    manage: () => NativePurchases.manageSubscriptions(),
  };
}
