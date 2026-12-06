// Abonnement : aucun achat possible dans la version web (l'achat intégré Apple vit dans l'application iPhone).
import { t } from "./i18n";

export interface Billing {
  isPremium(): Promise<boolean>;
  price(): Promise<string | null>;
  purchase(): Promise<boolean>;
  restore(): Promise<boolean>;
  manage(): Promise<void>;
}

/** Statut sans achat possible. */
export const noBilling: Billing = {
  isPremium: async () => false,
  price: async () => null,
  purchase: async () => { throw new Error(t("L’abonnement est disponible dans l’application iPhone.")); },
  restore: async () => false,
  manage: async () => undefined,
};
