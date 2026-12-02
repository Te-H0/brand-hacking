const siteCode = document.querySelector('meta[name="goatcounter-site"]')?.content.trim() ?? '';
const analyticsHost = location.protocol === 'https:' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(siteCode)
  ? `https://${siteCode}.goatcounter.com`
  : '';
export const analyticsEnabled = Boolean(analyticsHost);

let tracker;
let lastPath;

function getReferrerOrigin() {
  try {
    const referrer = new URL(document.referrer);
    if (!['https:', 'http:'].includes(referrer.protocol) || referrer.hostname === location.hostname) return '';
    return `${referrer.protocol}//${referrer.hostname}`;
  } catch {
    return '';
  }
}

function loadTracker() {
  tracker ??= new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://gc.zgo.at/count.js';
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.dataset.goatcounter = analyticsHost + '/count';
    script.dataset.goatcounterSettings = JSON.stringify({ no_onload: true, no_events: true });
    script.onload = () => resolve(window.goatcounter);
    script.onerror = () => resolve(null);
    document.head.append(script);
  });
  return tracker;
}

export function recordVisit(path, title) {
  if (!analyticsHost || path === lastPath) return;
  lastPath = path;
  const referrer = getReferrerOrigin();
  loadTracker().then((analytics) => analytics?.count?.({ path, title, referrer }));
}
