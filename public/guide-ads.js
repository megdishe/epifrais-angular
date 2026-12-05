// Chargé par consent.js UNIQUEMENT après un consentement explicite à la publicité.
// Seule la page d'accueil publique charge du code éditeur. Les annonces automatiques doivent rester désactivées dans AdSense.
(async function () {
  const response = await fetch('/api/public-ad', {cache:'no-store'});
  if (!response.ok) return;
  const {placement} = await response.json();
  if (!placement) return;
  const consent = window.googlefc = window.googlefc || {};
  consent.callbackQueue = consent.callbackQueue || [];
  const privacy = document.getElementById('privacy');
  const ad = document.getElementById('ad');
  let requested = false;
  function show() {
    if (requested) return;
    requested = true;
    const slot = document.createElement('ins');
    slot.className = 'adsbygoogle';
    slot.style.display = 'block';
    Object.assign(slot.dataset, {adClient:placement.client, adSlot:placement.slot, adFormat:'auto', fullWidthResponsive:'true'});
    document.getElementById('slot').appendChild(slot);
    ad.hidden = false;
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  }
  consent.callbackQueue.push({CONSENT_API_READY: () => {
    if (typeof window.__tcfapi !== 'function') return;
    window.__tcfapi('addEventListener', 2, (tc, ok) => {
      if (!ok || tc.cmpStatus !== 'loaded' || !['tcloaded','useractioncomplete'].includes(tc.eventStatus)) return;
      privacy.hidden = tc.gdprApplies !== true;
      const permitted = tc.gdprApplies === false || (tc.gdprApplies === true && tc.purpose?.consents?.[1] && tc.vendor?.consents?.[755]);
      if (permitted) show();
      else if (requested) location.reload();
    });
  }});
  privacy.onclick = () => consent.callbackQueue.push(() => consent.showRevocationMessage());
  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(placement.client);
  document.head.appendChild(script);
})().catch(() => { /* Keep the guide available when the network is unavailable. */ });
