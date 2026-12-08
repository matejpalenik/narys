CREATE INDEX sir_record_outbound_call_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->'extensions'->'frontend.requestCallSite'->>0), record_id)
  WHERE kind = 'frontend.OutboundHttpRequest';
--> statement-breakpoint
CREATE INDEX sir_record_receiver_request_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->'extensions'->'frontend_backend_bridge.assessedRequest'->>0), record_id)
  WHERE kind = 'frontend_backend_bridge.ReceiverAssessment';
--> statement-breakpoint
CREATE INDEX sir_record_guard_owner_idx
  ON sir_record (snapshot_pk, (narys_sir_index_json(payload)->>'guardId'), record_id)
  WHERE owner_id IS NOT NULL;
