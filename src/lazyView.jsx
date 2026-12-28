import { lazy, Suspense } from 'react';

// Code splitting for whole pages. Every lazy view registers here, so
// preloadViews() can fetch the rest once the app is up: afterwards opening a
// page needs no network, but the first start only loads what it shows.
const loaders = [];

export function lazyView(load, name) {
  let promise = null;
  const get = () => {
    if (!promise) {
      promise = load().then(m => ({ default: m[name] })).catch(async (e) => {
        promise = null;
        // After a deploy an old app asks for chunks that no longer exist:
        // reload once to get the new version instead of showing an error.
        if (navigator.onLine && !sessionStorage.getItem('boiz_chunk_reload')) {
          sessionStorage.setItem('boiz_chunk_reload', '1');
          window.location.replace('/?_r=' + Date.now());
          await new Promise(() => {});
        }
        throw e;
      });
    }
    return promise;
  };
  loaders.push(load);
  const Lazy = lazy(get);
  return function LazyView(props) {
    return <Suspense fallback={<div className="lv-wait"><span className="ww-spinner" /></div>}><Lazy {...props} /></Suspense>;
  };
}

export function preloadViews() {
  const run = async () => {
    // Quiet: a failure here only means the page loads when it is opened.
    for (const load of loaders) { try { await load(); } catch { return; } }
    sessionStorage.removeItem('boiz_chunk_reload');
  };
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 }); else setTimeout(run, 1500);
}
