-- Disposable source experiment. The publishing role may append. It cannot
-- replace a manifest, change a block, renew its lease or revalidate a base.
grant usage on schema compact to __publisher__;
grant select on compact.head,compact.pin,compact.block,compact.compat to __publisher__;
grant insert on compact.pin,compact.block,compact.compat to __publisher__;
grant update(n) on compact.head to __publisher__;
grant insert(space,snapshot,binding) on native.base to __publisher__;
create policy producer on compact.head to __publisher__ using (true);
create policy producer on compact.pin to __publisher__ using (true);
create policy producer on compact.block to __publisher__ using (true);
create policy producer on compact.compat to __publisher__ using (true);

-- Exact append at the next ordinal preserves existing seals. Every other
-- maintenance operation retains the original cascading invalidation.
create or replace function native.invalidate() returns trigger language plpgsql
set search_path=pg_catalog as $$
declare next_n int;
begin
 if tg_op='INSERT' and tg_table_name <> 'head' then
   select n+1 into strict next_n from compact.head where space=new.space for update;
   if tg_table_name='pin' then
     if new.n=next_n then return null; end if;
   elsif new.first_n=next_n then return null;
   end if;
 elsif tg_op='UPDATE' and tg_table_name='head' then
   if new.space=old.space and new.n=old.n+1 and new.generation=old.generation
     and new.expires=old.expires and exists(select from compact.pin where space=new.space and n=new.n)
   then return null; end if;
 end if;
 if tg_op <> 'INSERT' then update native.base set valid=false where space=old.space and valid; end if;
 if tg_op <> 'DELETE' then update native.base set valid=false where space=new.space and valid; end if;
 return null;
end
$$;
