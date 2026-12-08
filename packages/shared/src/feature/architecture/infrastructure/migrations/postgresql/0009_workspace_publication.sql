ALTER TABLE architecture_workspace
  ADD COLUMN published BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN publication_generation BIGINT NOT NULL DEFAULT 1
    CHECK (publication_generation BETWEEN 1 AND 9007199254740991);
