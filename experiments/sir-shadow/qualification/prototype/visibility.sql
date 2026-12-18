-- Single disposable domain. The application cannot access staging or base tables.
create role trial_reader nologin;
create table permits(w text, actor name, primary key(w,actor));
insert into permits values('test','trial_reader');
create table payload(k bytea primary key, v bytea not null, checksum bytea not null);
create table membership(root bytea, k bytea references payload(k), primary key(root,k));
create index block_ref on membership(k);
create table verified(n int primary key, id text unique, root bytea not null, receipt bytea, signature bytea, total int, expected_keys bytea not null);
create table attempts(n int primary key, generation int, expiry timestamptz not null);
create table visible(w text, n int references verified(n), id text, primary key(w,n));
create table head(w text primary key, n int);
insert into head values('test',-1);
create view readable with(security_barrier=true) as
 select v.n,y.id,y.root,y.receipt,y.signature from visible v join verified y using(n,id)
 join permits p on v.w=p.w and p.actor=current_user where v.w='test';
create view permitted_blocks with(security_barrier=true) as
 select s.n,b.k,b.v from readable s join membership m using(root)
 join payload b using(k) where sha256(b.v)=b.checksum;
grant select on readable,permitted_blocks to trial_reader;
-- Only a controlled publisher calls this function. Verified membership was independently loaded.
create function advance(seq int, expected text, gen int) returns text language plpgsql as $$
declare pos int; a attempts; y verified;
begin
 select n into strict pos from head where w='test' for update;
 select * into strict a from attempts where n=seq for update;
 if a.generation<>gen or a.expiry<=clock_timestamp() then raise exception 'stale'; end if;
 select * into strict y from verified where n=seq;
 if y.id is distinct from expected then raise exception 'conflict'; end if;
 if seq<=pos then
  if exists(select from visible where w='test' and n=seq and id=expected) then return 'already'; end if;
  raise exception 'conflict';
 end if;
 if seq<>pos+1 then raise exception 'out of order'; end if;
 if y.total<>(select count(*) from membership m join payload b using(k)
             where m.root=y.root and sha256(b.v)=b.checksum) then raise exception 'incomplete';end if;
 if y.expected_keys is distinct from (select sha256(string_agg(k,''::bytea order by k)) from membership where root=y.root)
 then raise exception 'wrong membership';end if;
 if a.expiry<=clock_timestamp() then raise exception 'expired';end if;
 insert into visible values('test',seq,expected);
 update head set n=seq where w='test';
 return 'advanced';
end $$;
revoke all on function advance(int,text,int) from public;
