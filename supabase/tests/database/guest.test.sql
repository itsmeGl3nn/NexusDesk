begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();

select has_role('nexus_guest', 'guest server role is installed');
select ok(not has_schema_privilege('anon', 'nexus', 'usage'), 'no browser access to guest data');
select ok(not has_table_privilege('nexus_guest','nexus.guest_sessions','SELECT'), 'guest keys stay private');
select ok(not has_table_privilege('nexus_guest','nexus.audit','UPDATE, DELETE'), 'no edits to the audit trail');
select ok(not has_table_privilege('nexus_guest','nexus.tenants','INSERT'), 'no arbitrary tenant provisioning');

set local role nexus_guest;
select * from nexus.open_guest(repeat('a', 64), true) \gset first_
select count(*) as starting_count from nexus.tickets \gset
insert into nexus.tickets (tenant_id,id,customer_name,customer_email,subject,description,assigned_to)
values (:'first_tenant_id','t1','Local test','local@example.test','Subject','Issue',:'first_id');
select * from nexus.open_guest(repeat('b', 64), true) \gset second_
select count(*) as other_count from nexus.tickets \gset
reset role;
select is(:starting_count,0,'a new workspace has no tickets');
select is(:other_count,0,'RLS isolates the other workspace even without a tenant filter');
select isnt(:'first_id'::uuid,:'second_id'::uuid,'sessions have distinct identities');
insert into nexus.tenants(id,name) values ('standard','Standard');
select throws_ok($$insert into nexus.profiles(tenant_id,id,email,first_name,last_name,role)
  values ('standard',gen_random_uuid(),'invalid@example.test','Test','User','admin')$$,
  '23503',null,'a normal profile still requires an existing Auth identity');
select throws_ok($$insert into nexus.profiles(tenant_id,id,first_name,last_name,role,guest)
  values ('standard',gen_random_uuid(),'Test','User','supervisor',true)$$,
  '23514',null,'guest identities cannot join an ordinary tenant');
set local role nexus_guest;
select * from nexus.open_guest(repeat('a', 64), false) \gset again_
select count(*) as own_count from nexus.tickets \gset
select nexus.erase_guest() as erased \gset
select count(*) as absent from nexus.open_guest(repeat('a', 64), false) \gset
select count(*) as remaining from nexus.open_guest(repeat('b', 64), false) \gset
reset role;
select is(:'again_id'::uuid,:'first_id'::uuid,'a returning visitor has the same identity');
select is(:own_count,1,'the saved ticket is still visible to its creator');
select ok(:'erased'::boolean,'a visitor can clear their own workspace');
select is(:absent,0,'a cleared session cannot be replayed');
select is(:remaining,1,'clearing leaves the other workspace intact');
select * from finish();
rollback;
