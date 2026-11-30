// Visits and a few moments of play (a round started, a hole finished, a
// share), counted with GoatCounter: no cookies and no personal data. Set
// CODE to the GoatCounter site code to switch it on.
const CODE = 'ramses';

export function startAnalytics() {
  if (!CODE || location.search.includes('debug')) return;
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://gc.zgo.at/count.js';
  s.dataset.goatcounter = `https://${CODE}.goatcounter.com/count`;
  document.head.appendChild(s);
}

export const analyticsOn = () => !!CODE;

export function track(event, title = event) {
  window.goatcounter?.count?.({ path: event, title, event: true });
}
