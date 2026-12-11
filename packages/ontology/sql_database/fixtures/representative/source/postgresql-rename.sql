-- Change the existing column's name and keep its constraint and index.
ALTER TABLE public.files RENAME COLUMN user_id TO owner_id;
