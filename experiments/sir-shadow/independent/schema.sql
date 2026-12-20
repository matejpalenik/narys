-- Disposable qualification database only. No production migrations or views.
create schema compact;
revoke all on schema public from public;
create role browsers nologin;
grant usage on schema compact to browsers;
create table compact.permit (space text primary key, principal name not null unique, enabled boolean not null default true);
create table compact.head (
  space text primary key references compact.permit, n int not null default -1,
  generation int not null default 1, expires timestamptz not null default now()+interval '2 hours'
);
create table compact.pin (
  space text references compact.head, n int check (n>=0),
  snapshot text not null, revision text not null, parent text, body text not null, signature bytea not null,
  primary key (space,n), unique(space,snapshot), unique(space,revision),
  foreign key(space,parent) references compact.pin(space,revision)
);
create table compact.block (
  space text not null, key bytea check(octet_length(key)=32), v bytea not null, first_n int not null,
  primary key(space,key), foreign key(space,first_n) references compact.pin(space,n)
);
create table compact.compat (
  space text not null, key bytea check(octet_length(key)=32), v bytea not null, first_n int not null,
  primary key(space,key), foreign key(space,first_n) references compact.pin(space,n)
);
create table compact.scene (
  space text not null, snapshot text not null, scene text not null, request text not null,
  primary key(space,snapshot,scene), foreign key(space,snapshot) references compact.pin(space,snapshot)
);
grant select on all tables in schema compact to browsers;
grant insert on compact.scene to browsers;
alter table compact.permit enable row level security;
create policy principal on compact.permit for select to browsers using (principal=current_user and enabled);
do $$
declare t text;
begin
  foreach t in array array['head','pin','block','compat','scene'] loop
    execute format('alter table compact.%I enable row level security',t);
    execute format('create policy permitted on compact.%I to browsers using (space in (select space from compact.permit))',t);
  end loop;
end $$;
