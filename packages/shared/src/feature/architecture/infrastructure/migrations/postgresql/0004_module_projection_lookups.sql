CREATE INDEX sir_record_written_module_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'moduleId'), record_id)
  WHERE kind = 'WrittenModuleReference';
--> statement-breakpoint
CREATE INDEX sir_record_module_resolution_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'referenceId'), record_id)
  WHERE kind = 'ModuleReferenceResolution';
