// Publicité : aucune dans la version web. L'interface est conservée pour l'interface utilisateur.
export interface Ads {
  start(): Promise<void>;
  /** `margin` : hauteur (px) à laisser libre sous la bannière (barre de navigation). */
  show(margin?: number): Promise<void>;
  hide(): Promise<void>;
  privacyChoices(): Promise<void>;
}

export const noAds: Ads = { start: async () => undefined, show: async () => undefined, hide: async () => undefined, privacyChoices: async () => undefined };
