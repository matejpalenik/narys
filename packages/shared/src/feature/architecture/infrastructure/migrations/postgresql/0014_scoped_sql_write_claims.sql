CREATE INDEX sir_record_sql_write_handoff_idx
  ON sir_record (snapshot_pk,
    (narys_sir_index_json(payload)->'extensions'->'backend_sql_bridge.backendHandoff'->>0),
    record_id)
  WHERE kind = 'backend_sql_bridge.WriteClaim';
--> statement-breakpoint
CREATE INDEX sir_record_sql_write_effect_idx
  ON sir_record (snapshot_pk,
    (narys_sir_index_json(payload)->'extensions'->'backend_sql_bridge.sqlWriteEffect'->>0),
    record_id)
  WHERE kind = 'backend_sql_bridge.WriteClaim';
--> statement-breakpoint
CREATE INDEX sir_record_sql_effect_reference_idx
  ON sir_record (snapshot_pk,
    (narys_sir_index_json(payload)->'extensions'->'sql_database.actionTargetReference'->>0),
    record_id)
  WHERE kind = 'sql_database.StatementEffect';
--> statement-breakpoint
CREATE INDEX sir_record_sql_target_resolution_idx
  ON sir_record (snapshot_pk,
    (narys_sir_index_json(payload)->'extensions'->'sql_database.resolvesTo'->>0),
    record_id)
  WHERE kind = 'sql_database.TargetReference';
--> statement-breakpoint
CREATE INDEX sir_record_behavior_path_continuation_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'nextPathId'), record_id)
  WHERE kind = 'BehaviorPath';
