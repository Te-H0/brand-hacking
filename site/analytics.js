const siteCode = document.querySelector('meta[name="goatcounter-site"]')?.content.trim() ?? '';
const analyticsHost = location.protocol === 'https:' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(siteCode)
  ? `https://${siteCode}.goatcounter.com`
  : '';

let tracker;
let lastPath;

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

export function recordVisit(path, title, counter) {
  if (!analyticsHost) return;

  if (path !== lastPath) {
    lastPath = path;
    loadTracker().then((analytics) => analytics?.count?.({ path, title, referrer: '' }));
  }

  if (!counter) return;
  fetch(analyticsHost + '/counter/' + encodeURIComponent(path) + '.json', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
    .then((response) => response.ok ? response.json() : null)
    .then((stats) => {
      const count = stats?.count?.replace(/[\s,]/g, '');
      if (!counter.isConnected || !/^\d+$/.test(count ?? '')) return;
      counter.textContent = `조회 ${Number(count).toLocaleString('ko-KR')}회`;
      counter.hidden = false;
    })
    .catch(() => {});
}
