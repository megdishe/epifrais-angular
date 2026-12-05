const install = document.querySelector('#installation');
document.querySelector('#install').onclick = () => install.showModal();
const choices = document.querySelector('#preferences');
const manage = document.querySelector('#manage');
const key = 'epi-ad-choice';
function choice() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return saved?.until > Date.now() ? saved.answer : null;
  } catch { return null; }
}
function remember(answer) {
  try { localStorage.setItem(key,JSON.stringify({answer,until:Date.now()+180*86400000})); } catch {}
  choices.close();
}
function loadAds() {
  if (!document.querySelector('script[src="/guide-ads.js"]')) {
    const script = document.createElement('script');
    script.src = '/guide-ads.js';
    document.head.appendChild(script);
  }
}
manage.onclick = () => choices.showModal();
document.querySelector('#deny').onclick = () => { remember('deny'); location.reload(); };
document.querySelector('#allow').onclick = () => { remember('allow'); loadAds(); };
fetch('/api/public-ad',{cache:'no-store'}).then(r => r.ok ? r.json() : {}).then(({placement}) => {
  if (!placement) return;
  manage.hidden = false;
  if (choice() === 'allow') loadAds();
}).catch(() => {});
