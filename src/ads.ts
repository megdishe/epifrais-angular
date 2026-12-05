// Publicité (AdMob) pour la formule gratuite, avec consentement UMP puis suivi (ATT).
// Jamais de bannière sur un écran qui montre un justificatif.
import { CONFIG } from "./config";

export interface Ads {
  /** Consentement + initialisation. Sans effet hors application. */
  start(): Promise<void>;
  /** `margin` : hauteur (px) à laisser libre sous la bannière (barre de navigation). */
  show(margin?: number): Promise<void>;
  hide(): Promise<void>;
  /** Rouvre le choix de confidentialité (obligatoire pour les utilisateurs concernés). */
  privacyChoices(): Promise<void>;
}

export const noAds: Ads = { start: async () => undefined, show: async () => undefined, hide: async () => undefined, privacyChoices: async () => undefined };

export async function nativeAds(): Promise<Ads> {
  const { AdMob, BannerAdSize, BannerAdPosition } = await import("@capacitor-community/admob");
  let ready = false;
  let shown = false;
  let want = false; // état souhaité par l'interface ; les actions natives sont exécutées une à une
  let starting: Promise<void> | undefined;
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (job: () => Promise<void>) => (queue = queue.then(job, job));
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
    show(margin = 0) {
      want = true;
      return enqueue(async () => {
        await start();
        if (!ready || !want || shown) return;
        try {
          await AdMob.showBanner({ adId: CONFIG.ads.banner, isTesting: CONFIG.ads.testing, adSize: BannerAdSize.ADAPTIVE_BANNER, position: BannerAdPosition.BOTTOM_CENTER, margin });
          shown = true;
        } catch { /* pas de pub, l'application reste utilisable */ }
      });
    },
    hide() {
      want = false;
      return enqueue(async () => {
        if (!shown) return;
        shown = false;
        try { await AdMob.removeBanner(); } catch { /* déjà retirée */ }
      });
    },
    async privacyChoices() {
      await start();
      await AdMob.showPrivacyOptionsForm();
    },
  };
}
