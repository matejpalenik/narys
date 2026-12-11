CREATE INDEX sir_record_region_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'regionId'), record_id)
  WHERE kind IN ('ControlPoint', 'BehaviorGroup');
