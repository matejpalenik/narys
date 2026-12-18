-- Inspect a closed, private replica directory with sqlite3 -readonly -json.
-- File size also includes the page that holds the database schema.
SELECT pagetype,
       count(*) AS pages,
       sum(pgsize) AS bytes,
       sum(payload) AS used,
       sum(unused) AS unused
  FROM dbstat
 WHERE name = 'blocks'
 GROUP BY pagetype
 ORDER BY pagetype;
