// The service worker, run against a fake network and cache: the app must open on a dead or crawling signal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
function boot(fetchImpl) {
  const on = {}, store = new Map([['https://app.test/', 'cached']]), puts = [], waits = [];
  const cache = { addAll: async () => {}, put: async (r) => { puts.push(r.url); } };
  const ctx = {
    self: { addEventListener: (k, f) => { on[k] = f; }, skipWaiting() {}, clients: { claim() {} } },
    caches: { open: async () => cache, keys: async () => [], match: async (r) => store.get(r.url) },
    fetch: fetchImpl, URL, location: { origin: 'https://app.test' }, setTimeout: (f, ms) => { waits.push(ms); return setTimeout(f, 5); }, Date, Promise, Response,
  };
  vm.runInNewContext(code, ctx);
  const get = (url) => { let p; on.fetch({ request: { method: 'GET', url }, respondWith: (x) => { p = x; }, waitUntil() {} }); return p; };
  return { get, puts, waits };
}
const res = (ok, name) => ({ ok, name, clone() { return this; } });
const within = (p, ms = 500) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('hung')), ms))]);

// online: network copy, and it is cached
let w = boot(async () => res(true, 'net'));
assert.equal((await within(w.get('https://app.test/'))).name, 'net');
await new Promise((r) => setTimeout(r, 10));
assert.deepEqual(w.puts, ['https://app.test/']);
// offline: cached copy
w = boot(async () => { throw new Error('offline'); });
assert.equal(await within(w.get('https://app.test/')), 'cached');
// server error: cached copy, and the error page never replaces it
w = boot(async () => res(false, 'error page'));
assert.equal(await within(w.get('https://app.test/')), 'cached');
await new Promise((r) => setTimeout(r, 10));
assert.deepEqual(w.puts, []);
// signal so weak the request never answers: cached copy instead of a blank screen
w = boot(() => new Promise(() => {}));
assert.equal(await within(w.get('https://app.test/')), 'cached');
// and only the first file waits: the rest of the page opens from the cache at once
{
  const waits = w.waits.length;
  assert.equal(waits, 1);
  assert.equal(await within(w.get('https://app.test/')), 'cached');
  assert.deepEqual(w.waits.slice(1), [0]);
}
// slow but nothing cached: keep waiting for the network
w = boot(() => new Promise((r) => setTimeout(() => r(res(true, 'late')), 40)));
assert.equal((await within(w.get('https://app.test/new.js'))).name, 'late');
console.log('service worker ok');
