// Encrypted, per-user cache of patient-level records (recommendation agreed 2 Dec 2026):
//  - only the minimal fields MARS uses (no names, NIN or phone numbers are ever requested);
//  - AES-GCM with a key the page cannot export, kept in the browser's IndexedDB;
//  - one account on one server: another user's cache is wiped when someone else signs in;
//  - wiped at sign-out, after 14 days unused, and never written on a "shared computer" sign-in.
// This protects copied browser files; it does not protect an unlocked device that is already compromised.
import type { Med, Test } from '../engine/types'

export const CACHE_MAX_AGE_DAYS = 14
const DB = 'mars-cache'
const STORE = 'kv'

export interface DistrictCache {
    district: string
    tests: Test[]
    meds: Med[]
    /** ISO time of the last complete sync (used for updatedAfter) */
    syncedAt: string
    /** first day covered */
    from: string
}

/** Storage back end: IndexedDB in the browser, a Map in tests. */
export interface KV {
    get(k: string): Promise<any>
    set(k: string, v: any): Promise<void>
    del(k: string): Promise<void>
    keys(): Promise<string[]>
}

export function memoryKV(): KV {
    const m = new Map<string, any>()
    return {
        get: async (k) => m.get(k),
        set: async (k, v) => void m.set(k, v),
        del: async (k) => void m.delete(k),
        keys: async () => [...m.keys()],
    }
}

export function indexedKV(): KV | null {
    if (typeof indexedDB === 'undefined') return null
    const open = () =>
        new Promise<IDBDatabase>((res, rej) => {
            const r = indexedDB.open(DB, 1)
            r.onupgradeneeded = () => r.result.createObjectStore(STORE)
            r.onsuccess = () => res(r.result)
            r.onerror = () => rej(r.error)
        })
    const tx = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
        const db = await open()
        return await new Promise<T>((res, rej) => {
            const q = f(db.transaction(STORE, mode).objectStore(STORE))
            q.onsuccess = () => res(q.result)
            q.onerror = () => rej(q.error)
        }).finally(() => db.close())
    }
    return {
        get: (k) => tx('readonly', (s) => s.get(k)),
        set: async (k, v) => void (await tx('readwrite', (s) => s.put(v, k))),
        del: async (k) => void (await tx('readwrite', (s) => s.delete(k))),
        keys: async () => (await tx('readonly', (s) => s.getAllKeys())).map(String),
    }
}

/** Whether this sign-in asked for no caching (the sign-in page's "shared computer" box). */
export const sharedComputer = (): boolean => {
    try {
        return localStorage.getItem('mars-shared') === '1'
    } catch {
        return true
    }
}

export class PatientCache {
    private key: CryptoKey | null = null
    constructor(
        private kv: KV,
        private owner: string, // `${server}|${username}`
        private now: () => number = Date.now
    ) {}

    private async cryptoKey(): Promise<CryptoKey> {
        if (this.key) return this.key
        let k = (await this.kv.get('key')) as CryptoKey | undefined
        if (!k) {
            k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
            await this.kv.set('key', k)
        }
        return (this.key = k)
    }

    /** Wipe everything that belongs to another account, or that has not been used for 14 days. */
    async housekeeping(): Promise<void> {
        const meta = ((await this.kv.get('meta')) || {}) as { owner?: string; lastUsed?: number }
        const stale = meta.lastUsed != null && this.now() - meta.lastUsed > CACHE_MAX_AGE_DAYS * 86400000
        if ((meta.owner && meta.owner !== this.owner) || stale) await this.clear()
        await this.kv.set('meta', { owner: this.owner, lastUsed: this.now() })
    }

    async clear(): Promise<void> {
        for (const k of await this.kv.keys()) await this.kv.del(k)
        this.key = null
    }

    async read(district: string): Promise<DistrictCache | null> {
        const box = (await this.kv.get('d:' + district)) as { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer } | undefined
        if (!box) return null
        try {
            const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv }, await this.cryptoKey(), box.data)
            const v = JSON.parse(new TextDecoder().decode(plain)) as DistrictCache
            return v.district === district ? v : null
        } catch {
            await this.kv.del('d:' + district) // unreadable (key lost): reload instead
            return null
        }
    }

    async write(c: DistrictCache): Promise<void> {
        const iv = crypto.getRandomValues(new Uint8Array(12))
        const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.cryptoKey(), new TextEncoder().encode(JSON.stringify(c)))
        await this.kv.set('d:' + c.district, { iv, data })
    }
}

/** Remove all cached patient records (called at sign-out). */
export async function wipeCache(): Promise<void> {
    const kv = indexedKV()
    if (kv) for (const k of await kv.keys()) await kv.del(k)
}
