CREATE INDEX sir_record_auth_handoff_operation_idx
  ON sir_record (snapshot_pk,
    (narys_sir_index_json(payload)->'extensions'->'auth_backend_bridge.assessedHttpOperation'->>0),
    record_id)
  WHERE kind = 'auth_backend_bridge.AuthHandoffAssessment';
