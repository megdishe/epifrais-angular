// Publicité (AdMob) pour la formule gratuite, avec consentement UMP puis suivi (ATT).
// Jamais de bannière sur un écran qui montre un justificatif.
import { CONFIG } from "./config";

export interface Ads {
  /** Consentement + initialisation. Sans effet hors application. */
  start(): Promise<void>;
  show(): Promise<void>;
  hide(): Promise<void>;
  /** Rouvre le choix de confidentialité (obligatoire pour les utilisateurs concernés). */
  privacyChoices(): Promise<void>;
}

export const noAds: Ads = { start: async () => undefined, show: async () => undefined, hide: async () => undefined, privacyChoices: async () => undefined };

export async function nativeAds(): Promise<Ads> {
  const { AdMob, BannerAdSize, BannerAdPosition } = await import("@capacitor-community/admob");
  let ready = false;
  let shown = false;
  let starting: Promise<void> | undefined;
  const start = () =>
    (starting ??= (async () => {
      try {
        await AdMob.initialize();
        const info = await AdMob.requestConsentInfo();
        if (info.isConsentFormAvailable && info.status === "REQUIRED") await AdMob.showConsentForm();
        await AdMob.requestTrackingAuthorization(); // iOS : fenêtre d'autorisation du suivi
        ready = (await AdMob.requestConsentInfo()).canRequestAds;
      } catch {
        ready = false; // en cas de doute, pas de pub
      }
    })());
  return {
    start,
    async show() {
      await start();
      if (!ready || shown) return;
      try {
        await AdMob.showBanner({ adId: CONFIG.ads.banner, isTesting: CONFIG.ads.testing, adSize: BannerAdSize.ADAPTIVE_BANNER, position: BannerAdPosition.BOTTOM_CENTER, margin: 0 });
        shown = true;
      } catch { /* pas de pub, l'application reste utilisable */ }
    },
    async hide() {
      if (!shown) return;
      shown = false;
      try { await AdMob.removeBanner(); } catch { /* déjà retirée */ }
    },
    async privacyChoices() {
      await start();
      await AdMob.showPrivacyOptionsForm();
    },
  };
}
