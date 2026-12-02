-- Synthetic embedded cache for the Narys SQL ontology.
CREATE TABLE cache_entries (
    cache_key TEXT NOT NULL PRIMARY KEY,
    payload TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE INDEX cache_expiry_idx ON cache_entries (expires_at, cache_key);
