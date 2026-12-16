CREATE INDEX sir_record_binding_target_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'callableId'), record_id)
  WHERE kind = 'TargetBinding';
--> statement-breakpoint
CREATE INDEX sir_record_call_reference_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'targetReferenceId'), record_id)
  WHERE kind = 'CallSite';
