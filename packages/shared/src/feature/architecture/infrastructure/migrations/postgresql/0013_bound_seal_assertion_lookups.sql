CREATE OR REPLACE FUNCTION public.sir_guard_snapshot() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.state = 'sealed' THEN
      RAISE EXCEPTION 'sealed snapshot requires retention operation';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'building' OR EXISTS (SELECT 1 FROM sir_snapshot s WHERE s.state = 'sealed'
      AND (s.snapshot_pk = NEW.snapshot_pk OR (s.workspace_id = NEW.workspace_id AND s.snapshot_id = NEW.snapshot_id))) THEN
      RAISE EXCEPTION 'snapshot must begin in building state and cannot replace a sealed snapshot';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.state = 'sealed' THEN
    RAISE EXCEPTION 'sealed snapshot is immutable';
  END IF;
  IF NEW.build_fence < OLD.build_fence OR NEW.write_epoch < OLD.write_epoch THEN
    RAISE EXCEPTION 'build fence and write epoch must be monotonic';
  END IF;
  IF NEW.state = 'sealed' THEN
    IF NOT EXISTS (SELECT 1 FROM sir_record r JOIN sir_revision v ON v.workspace_id=NEW.workspace_id AND v.revision_identifier=NEW.revision_identifier WHERE r.snapshot_pk=NEW.snapshot_pk AND r.record_id=NEW.source_revision_id AND r.kind='SourceRevision' AND (narys_sir_index_json(r.payload)->>'revisionIdentifier')=v.revision_identifier AND (narys_sir_index_json(r.payload)->>'repositoryIdentifier')=v.repository_identifier) THEN
      RAISE EXCEPTION 'primary revision does not match snapshot scope';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM sir_index_state i WHERE i.snapshot_pk=NEW.snapshot_pk AND i.status='ready') THEN
      RAISE EXCEPTION 'snapshot indexes not ready';
    END IF;
    -- Each lookup must use the assertion key even before the new snapshot has statistics.
    IF EXISTS (
      SELECT 1 FROM sir_assertion a
      LEFT JOIN LATERAL (
        SELECT TRUE AS found FROM sir_assertion_support s
        WHERE s.snapshot_pk = a.snapshot_pk AND s.assertion_key = a.assertion_key
        LIMIT 1
      ) support ON TRUE
      WHERE a.snapshot_pk = NEW.snapshot_pk AND support.found IS NULL
    ) THEN
      RAISE EXCEPTION 'assertion without support';
    END IF;
    IF EXISTS (
      SELECT 1 FROM sir_association a
      LEFT JOIN LATERAL (
        SELECT TRUE AS found FROM sir_assertion p
        WHERE p.snapshot_pk = a.snapshot_pk AND p.association_id = a.association_id
        LIMIT 1
      ) provenance ON TRUE
      WHERE a.snapshot_pk = NEW.snapshot_pk AND provenance.found IS NULL
    ) THEN
      RAISE EXCEPTION 'association without provenance';
    END IF;
    IF EXISTS (SELECT 1 FROM sir_coverage c WHERE c.snapshot_pk=NEW.snapshot_pk AND ((c.status='partial' AND NOT EXISTS (SELECT 1 FROM sir_coverage_gap g WHERE g.snapshot_pk=c.snapshot_pk AND g.subject_id=c.subject_id AND g.analysis=c.analysis)) OR (c.status='complete' AND EXISTS (SELECT 1 FROM sir_coverage_gap g WHERE g.snapshot_pk=c.snapshot_pk AND g.subject_id=c.subject_id AND g.analysis=c.analysis)))) THEN
      RAISE EXCEPTION 'inconsistent coverage';
    END IF;
    IF NEW.admission_mode='production' AND (EXISTS (SELECT 1 FROM sir_record r WHERE r.snapshot_pk=NEW.snapshot_pk AND r.identity_policy='fixture') OR EXISTS (SELECT 1 FROM sir_assertion_support s WHERE s.snapshot_pk=NEW.snapshot_pk AND s.basis='fixture')) THEN
      RAISE EXCEPTION 'fixture content cannot be published';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
