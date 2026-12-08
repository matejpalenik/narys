CREATE INDEX sir_record_call_caller_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'callerId'), record_id)
  WHERE kind = 'CallSite';
