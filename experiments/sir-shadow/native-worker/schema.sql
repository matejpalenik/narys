-- Only the disposable PostgreSQL database created by the integration runner.
create schema native;
revoke all on schema native from public;

create table native.principal (
  workspace text primary key,
  principal name not null unique,
  space text not null,
  enabled boolean not null default true,
  unique (workspace, space)
);
create table native.delivery (
  workspace text not null,
  space text not null,
  revision text not null,
  snapshot text not null,
  base text not null,
  body bytea not null,
  signature bytea not null,
  primary key (workspace,snapshot),
  foreign key (workspace,space) references native.principal(workspace,space)
);
alter table native.principal enable row level security;
alter table native.delivery enable row level security;
create policy self on native.principal for select using(principal=current_user and enabled);
create policy visible on native.delivery for select using(workspace in (select workspace from native.principal));
