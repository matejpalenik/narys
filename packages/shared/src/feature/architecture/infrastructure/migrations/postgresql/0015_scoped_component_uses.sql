CREATE INDEX sir_record_component_use_reference_idx
  ON sir_record (snapshot_pk,
    (narys_sir_index_json(payload)->'extensions'->'nextjs_app_router.componentReference'->>0),
    record_id)
  WHERE kind = 'nextjs_app_router.ComponentUse';
