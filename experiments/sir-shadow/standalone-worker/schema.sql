-- Disposable database only. The worker's unqualified job queries resolve
-- to these tables. It has no privileges on any public.sir_* relation.
create table native.sir_revision (
 like public.sir_revision including all,
 foreign key (workspace_id) references public.architecture_workspace(id)
);
create table native.base (
 space text not null, snapshot text not null, binding text not null,
 valid boolean not null default true,
 fence boolean not null default false check(not fence),
 primary key(space,snapshot),
 foreign key(space,snapshot) references compact.pin(space,snapshot)
);
create sequence native.snapshot_keys;
create table native.sir_snapshot (
 snapshot_pk bigint primary key, workspace_id text not null, snapshot_id text not null,
 revision_identifier text not null, source_revision_id text not null, space text not null,
 base text not null, seal jsonb not null, state text not null check (state='sealed'),
 unique(workspace_id,snapshot_pk), unique(workspace_id,snapshot_id),
 unique(workspace_id,revision_identifier,snapshot_id),
 foreign key(workspace_id,revision_identifier) references native.sir_revision,
 foreign key(space,base) references native.base,
 check(seal->>'workspaceId'=workspace_id and seal->>'snapshotId'=snapshot_id
   and seal->>'sourceRevisionId'=source_revision_id and seal->>'snapshotKey'=snapshot_pk::text)
);
alter table native.delivery add foreign key(workspace,revision,snapshot)
 references native.sir_snapshot(workspace_id,revision_identifier,snapshot_id);
alter table native.delivery add foreign key(space,base) references native.base;
create table native.sir_workspace_head (
 like public.sir_workspace_head including all,
 foreign key(workspace_id,desired_revision_identifier) references native.sir_revision,
 foreign key(workspace_id,active_snapshot_pk) references native.sir_snapshot(workspace_id,snapshot_pk)
);
create table native.sir_worker_job (
 like public.sir_worker_job including all,
 foreign key(workspace_id) references public.architecture_workspace,
 foreign key(workspace_id,revision_identifier,snapshot_id)
 references native.sir_snapshot(workspace_id,revision_identifier,snapshot_id)
);
create table native.sir_completed_revision (
 like public.sir_completed_revision including all,
 foreign key(workspace_id,revision_identifier) references native.sir_worker_job,
 foreign key(workspace_id,revision_identifier,snapshot_id)
 references native.sir_snapshot(workspace_id,revision_identifier,snapshot_id)
);
create table native.sir_scene_request (
 like public.sir_scene_request including all,
 foreign key(snapshot_pk) references native.sir_snapshot
);
create view native.status as select workspace_id,revision_identifier,state,
  outcome_json->>'eligibility' as eligibility from native.sir_worker_job;
-- The imported base is frozen. Maintenance of compact storage invalidates
-- all revisions in the affected space, including descendants. The worker
-- cannot perform maintenance or revalidate its own base.
create function native.invalidate() returns trigger language plpgsql
set search_path=pg_catalog as $$
begin
 if tg_op <> 'INSERT' then update native.base set valid=false where space=old.space and valid; end if;
 if tg_op <> 'DELETE' then update native.base set valid=false where space=new.space and valid; end if;
 return null;
end
$$;
do $$
declare t text;
begin
 foreach t in array array['pin','head','block','compat'] loop
  execute format('create trigger invalidate after update or delete or insert on compact.%I for each row execute function native.invalidate()',t);
 end loop;
end $$;
