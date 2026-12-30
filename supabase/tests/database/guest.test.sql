begin;
grant nexus_ai to current_user with inherit false, set true;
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

-- Simulate data written by the original trigger before the migration.
insert into nexus.tickets (tenant_id,id,customer_name,customer_email,subject,description,status,resolution)
values (:'second_tenant_id','legacy','Guest','guest@example.test','Test','Issue','resolved','Fixed');
select is((select count(*) from nexus.resolutions where tenant_id = :'second_tenant_id'),0::bigint,
  'new guest resolutions never enter the retrieval corpus');
insert into nexus.resolutions(tenant_id,id,customer_email,subject,description,resolution,resolved_at)
values (:'second_tenant_id','legacy','guest@example.test','Test','Issue','Fixed',now())
on conflict do nothing;
insert into nexus.resolution_vectors(tenant_id,id,resolution_revision,model,document_version,embedding)
select tenant_id,id,resolution_revision,'text-embedding-3-small',1,array_fill(0.5::real,array[1536])
from nexus.resolutions where tenant_id=:'second_tenant_id';
set local role nexus_ai;
select count(*) as leaked_docs from nexus.resolutions where tenant_id=:'second_tenant_id' \gset
select count(*) as leaked_vectors from nexus.resolution_vectors where tenant_id=:'second_tenant_id' \gset
reset role;
select is(:leaked_docs,0,'AI role cannot read legacy guest text');
select is(:leaked_vectors,0,'AI role cannot read legacy guest vectors');

update nexus.guest_sessions set created_at=now()-interval '24 hours' where tenant_id=:'second_tenant_id';
set local role nexus_guest;
select count(*) as expired from nexus.open_guest(repeat('b',64),false) \gset
select count(*) as expired_rows from nexus.tickets \gset
select nexus.erase_guest() as expired_delete \gset
reset role;
select is(:expired,0,'a session expires at 24 hours even with a valid cookie');
select is(:expired_rows,0,'expired access cannot read tickets');
select ok(not :'expired_delete'::boolean,'expired access cannot erase the workspace');
select * from finish();
rollback;
