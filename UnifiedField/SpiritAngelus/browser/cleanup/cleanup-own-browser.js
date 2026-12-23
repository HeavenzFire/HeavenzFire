(() => {
  'use strict';
  const STORAGE_NAMES = ['precise_location_identity', 'oai-did', 'mapbox.eventData'];
  const COOKIE_NAMES = ['_fbp', '_rdt_uuid'];
  const TARGETS = new Set([...STORAGE_NAMES, ...COOKIE_NAMES]);
  const storageNames = storage => {
    const names = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (TARGETS.has(name)) names.push(name);
    }
    return names;
  };
  const visibleCookieNames = () => (document.cookie || '').split(';').map(part => {
    const index = part.indexOf('=');
    return (index < 0 ? part : part.slice(0, index)).trim();
  }).filter(name => COOKIE_NAMES.includes(name));
  const indexedDbMatches = async () => {
    if (!('databases' in indexedDB)) return { supported: false, matches: [] };
    const matches = [];
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue;
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(info.name);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(new Error('indexeddb_open_failed'));
      });
      for (const storeName of Array.from(db.objectStoreNames)) {
        const keys = await new Promise((resolve, reject) => {
          const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAllKeys();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(new Error('indexeddb_key_scan_failed'));
        });
        for (const key of keys) if (typeof key === 'string' && STORAGE_NAMES.includes(key)) matches.push({ database: info.name, store: storeName, name: key });
      }
      db.close();
    }
    return { supported: true, matches };
  };
  const scan = async () => {
    const idb = await indexedDbMatches().catch(() => ({ supported: false, matches: [], error: 'indexeddb_scan_unavailable' }));
    let cookies = [];
    if ('cookieStore' in window) {
      try { cookies = (await cookieStore.getAll()).filter(c => COOKIE_NAMES.includes(c.name)).map(c => ({ name: c.name, domain: c.domain, path: c.path })); }
      catch { cookies = visibleCookieNames().map(name => ({ name })); }
    } else cookies = visibleCookieNames().map(name => ({ name }));
    return { localStorage: storageNames(localStorage), sessionStorage: storageNames(sessionStorage), indexedDB: idb, cookieDescriptors: cookies };
  };
  const removeIndexedDbKeys = async matches => {
    for (const m of matches) await new Promise(resolve => {
      const tx = indexedDB.transaction(m.database, 'readwrite');
      tx.objectStore(m.store).delete(m.name);
      tx.oncomplete = resolve; tx.onerror = resolve; tx.onabort = resolve;
    });
  };
  const reportView = snapshot => ({ localStorage: snapshot.localStorage, sessionStorage: snapshot.sessionStorage, indexedDB: { supported: snapshot.indexedDB.supported, names: snapshot.indexedDB.matches.map(x => x.name) }, cookies: snapshot.cookieDescriptors.map(c => c.name) });
  const removeCookies = async before => {
    if ('cookieStore' in window) {
      for (const c of await cookieStore.getAll()) if (COOKIE_NAMES.includes(c.name)) await cookieStore.delete({ name: c.name, domain: c.domain, path: c.path });
      return;
    }
    const paths = new Set(['/']); let current = '';
    for (const part of location.pathname.split('/').filter(Boolean)) { current += '/' + part; paths.add(current); }
    for (const name of COOKIE_NAMES) if (before.cookieDescriptors.some(c => c.name === name)) for (const p of paths) document.cookie = name + '=; Max-Age=0; path=' + p + '; SameSite=Lax';
  };
  (async () => {
    const before = await scan();
    const prompt = [
      'Spirit Angelus exact-name cleanup — current origin only.',
      'WARNING: deletion is not reliably reversible. Sites may recreate names; cookies may affect login/session state.',
      'Only listed names are targeted. Values are not displayed or logged.',
      'Before localStorage: ' + before.localStorage.join(', '),
      'Before sessionStorage: ' + before.sessionStorage.join(', '),
      'Before IndexedDB keys: ' + before.indexedDB.matches.map(x => x.name).join(', '),
      'Before cookies: ' + before.cookieDescriptors.map(x => x.name).join(', '),
      'Proceed with exact-name deletion?'
    ].join('\n');
    if (!window.confirm(prompt)) { console.log({ status: 'CANCELLED', before: reportView(before) }); return; }
    for (const name of STORAGE_NAMES) { try { localStorage.removeItem(name); } catch {} try { sessionStorage.removeItem(name); } catch {} }
    await removeIndexedDbKeys(before.indexedDB.matches);
    await removeCookies(before);
    const after = await scan();
    console.log({ status: 'COMPLETED_BEST_EFFORT', before: reportView(before), after: reportView(after), note: 'Names and presence only. HttpOnly or non-visible cookies require exact-name removal in browser site-data settings. IndexedDB scan unavailable means UNKNOWN.' });
  })().catch(() => console.log({ error: 'cleanup_failed_no_values_logged' }));
})();