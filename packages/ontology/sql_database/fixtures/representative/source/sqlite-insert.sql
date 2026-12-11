INSERT INTO cache_entries (cache_key, payload, expires_at)
VALUES (@key, @payload, @expires)
RETURNING cache_key;
