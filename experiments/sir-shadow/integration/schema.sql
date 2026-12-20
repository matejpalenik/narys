-- Disposable independent cluster only. No entry grants visibility on its own.
create table compact.delivery(
  space text not null,
  workspace text not null,
  snapshot text not null,
  base text not null,
  body text not null,
  signature bytea not null,
  primary key(space,workspace,snapshot),
  foreign key(space,base) references compact.pin(space,snapshot)
);
grant select on compact.delivery to browsers;
alter table compact.delivery enable row level security;
create policy permitted on compact.delivery for select to browsers
  using(space in (select space from compact.permit));
