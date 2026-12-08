CREATE INDEX sir_record_workflow_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'workflowId'), record_id)
  WHERE kind IN ('WorkflowStep', 'WorkflowTransition');
