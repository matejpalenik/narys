-- NULL preserves the normalized encoding for all historical seals. The existing
-- payload epoch and immutable-row guards also cover this new column.
ALTER TABLE sir_record ADD COLUMN local_fact_run_v1 TEXT,
  ADD CONSTRAINT sir_record_local_run_fk FOREIGN KEY (snapshot_pk, local_fact_run_v1)
    REFERENCES sir_producer_run(snapshot_pk, run_id);
