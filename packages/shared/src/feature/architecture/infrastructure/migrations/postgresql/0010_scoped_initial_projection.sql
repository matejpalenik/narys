-- Match the whitespace and line terminators removed by ECMAScript String.prototype.trim.
CREATE FUNCTION narys_sir_has_description(payload json) RETURNS boolean
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  RETURN btrim(narys_sir_index_json(payload)->>'semanticDescription',
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') <> '';
--> statement-breakpoint
CREATE INDEX sir_record_described_architecture_idx ON sir_record(snapshot_pk, kind, record_id)
  WHERE kind IN ('System', 'Application', 'Component') AND narys_sir_has_description(payload);
--> statement-breakpoint
CREATE INDEX sir_record_root_sequence_idx ON sir_record(snapshot_pk, record_id)
  WHERE kind = 'Sequence' AND placement_kind = 'root';
