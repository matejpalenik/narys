-- Synthetic upload transaction.
BEGIN;

INSERT INTO public.files (id, team_id, owner_id, created_at)
VALUES (101, 7, 42, '2026-01-01T00:00:00Z')
RETURNING id;

UPDATE public.files
SET reserved = TRUE
WHERE id = 101 AND reserved = FALSE;

COMMIT;

SELECT reserved FROM public.files WHERE id = 101;
