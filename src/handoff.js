// Moving between Scry and Tide, its sister app on another subdomain. A page load can't be
// animated across origins, so each side plays half: the leaving app turns into the sister
// app's sky and fades out, then the arriving app sees `?from=` and fades its content in.

const HANDOFF_MS = 700;
const ARRIVAL_PARAM = 'from';

// Click handler for the sister app's wordmark. Modified clicks (new tab, new window) and
// reduced motion fall through to a plain navigation.
export function leaveForSister(event) {
  const isPlainClick = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!isPlainClick || prefersReducedMotion) return;

  event.preventDefault();
  const sisterUrl = event.currentTarget.href;
  document.documentElement.classList.add('leaving');
  setTimeout(() => { location.href = sisterUrl; }, HANDOFF_MS);
}

// Runs before the first render: fades the page in when we came from the sister app, and
// undoes the fade-out when the back button restores this page from the back/forward cache.
export function setUpHandoff() {
  const url = new URL(location.href);
  if (url.searchParams.has(ARRIVAL_PARAM)) {
    document.documentElement.classList.add('arriving');
    url.searchParams.delete(ARRIVAL_PARAM);
    history.replaceState(null, '', url);
  }
  addEventListener('pageshow', (event) => {
    if (event.persisted) document.documentElement.classList.remove('leaving');
  });
}
