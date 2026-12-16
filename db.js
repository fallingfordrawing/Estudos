// db.js — armazenamento local (IndexedDB). Nada sai do aparelho.
export const DB_NAME = "tj-estudos";
export const DB_VERSION = 1; // versão do ESQUEMA do banco local; mudanças exigem migração em onupgradeneeded

const STORES = {
  materias: { keyPath: "id" },
  lacunas: { keyPath: "uid", idx: ["materia"] },
  arquivadas: { keyPath: "uid", idx: ["materia"] },
  progresso: { keyPath: "uid", idx: ["materia"] },
  orfaos: { keyPath: "n", auto: true, idx: ["materia"] },
  recuperacao: { keyPath: "n", auto: true },
  registro: { keyPath: "n", auto: true },
  meta: { keyPath: "k" },
};

let dbp = null;
export function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    let rq;
    try { rq = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { rej(e); return; }
    rq.onupgradeneeded = ev => {
      const db = rq.result;
      // v0 -> v1: cria tudo. Futuras versões: acrescentar blocos `if (ev.oldVersion < N) {...}` sem apagar dados.
      if (ev.oldVersion < 1) {
        for (const [name, o] of Object.entries(STORES)) {
          const s = db.createObjectStore(name, { keyPath: o.keyPath, autoIncrement: !!o.auto });
          (o.idx || []).forEach(i => s.createIndex(i, i));
        }
      }
    };
    rq.onsuccess = () => { const db = rq.result; db.onversionchange = () => { db.close(); dbp = null; }; res(db); };
    rq.onerror = () => rej(rq.error);
    rq.onblocked = () => rej(new Error("O banco local está aberto em outra aba antiga. Feche as outras abas do app e tente de novo."));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function getAll(store, index, key) {
  const db = await open(); const t = db.transaction(store, "readonly"); const s = t.objectStore(store);
  return req(index ? s.index(index).getAll(key) : s.getAll());
}
export async function getAllKeys(store, index, key) {
  const db = await open(); const t = db.transaction(store, "readonly"); const s = t.objectStore(store);
  return req(index ? s.index(index).getAllKeys(key) : s.getAllKeys());
}
export async function get(store, key) { const db = await open(); return req(db.transaction(store, "readonly").objectStore(store).get(key)); }
export async function getMany(store, keys) {
  const db = await open(); const s = db.transaction(store, "readonly").objectStore(store);
  return Promise.all(keys.map(k => req(s.get(k))));
}
export async function count(store, index, key) { const db = await open(); const s = db.transaction(store, "readonly").objectStore(store); return req(index ? s.index(index).count(key) : s.count()); }

// Transação atômica: tudo ou nada. fn(t) recebe {put, del, clear, add, store} e deve ser síncrona.
export async function run(stores, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    let t;
    try { t = db.transaction(stores, "readwrite"); } catch (e) { rej(e); return; }
    let out;
    t.oncomplete = () => res(out);
    t.onabort = () => rej(t.error || new Error("Operação cancelada: nada foi gravado."));
    t.onerror = ev => { ev.preventDefault && ev.preventDefault(); };
    const api = {
      put: (st, v) => t.objectStore(st).put(v),
      add: (st, v) => t.objectStore(st).add(v),
      del: (st, k) => t.objectStore(st).delete(k),
      clear: st => t.objectStore(st).clear(),
      store: st => t.objectStore(st),
    };
    try {
      out = fn(api);
      // gancho só para testes automáticos de falha (nunca definido no uso normal)
      if (globalThis.__TJ_FAIL && globalThis.__TJ_FAIL(stores)) throw new Error("Falha simulada de gravação (teste).");
    } catch (e) { try { t.abort(); } catch (_) {} rej(e); }
  });
}

export const getMeta = async (k, d) => { try { const r = await get("meta", k); return r ? r.v : d; } catch (e) { return d; } };
export const setMeta = (k, v) => run(["meta"], t => t.put("meta", { k, v }));

export async function wipeAll() { return run(Object.keys(STORES), t => Object.keys(STORES).forEach(s => t.clear(s))); }
export const STORE_NAMES = Object.keys(STORES);
