// Quality tier store: ?quality= override wins, then persisted storage,
// then the default tier. The tier table (values per tier) is the game's;
// this owns validation, the query/storage reads and persistence.

export function createQualityStore({ tiers, storageKey, search = '', storage = null, defaultTier = 'med' }) {
    const isTier = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(tiers, v);
    const fromQuery = new URLSearchParams(search).get('quality');
    let saved = null;
    try { saved = storage?.getItem(storageKey); } catch { /* storage unavailable (private mode etc.) */ }
    let tier = isTier(fromQuery) ? fromQuery : isTier(saved) ? saved : defaultTier;
    return {
        get tier() { return tier; },
        /** Quality values for the current tier. */
        get current() { return tiers[tier]; },
        isTier,
        /** Validate + switch + persist. Returns false for an unknown tier. */
        set(next) {
            if (!isTier(next)) return false;
            tier = next;
            try { storage?.setItem(storageKey, tier); } catch { /* ignore */ }
            return true;
        },
    };
}
