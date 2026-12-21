begin;
-- The local migration owner can administer the roles. Exercise each grant
-- explicitly within this rollback-only test transaction.
grant nexus_seed, nexus_api, nexus_ai to current_user with inherit false, set true;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();

select has_schema('nexus', 'the demo schema exists');
select ok(not has_schema_privilege('anon', 'nexus', 'usage'), 'anonymous clients cannot access the demo');
select ok(not has_schema_privilege('authenticated', 'nexus', 'usage'), 'signed-in clients cannot access the demo');
select ok(not has_table_privilege('nexus_api','nexus.audit','UPDATE'), 'API cannot edit audit entries');
select ok(not has_table_privilege('nexus_api','nexus.audit','DELETE, TRUNCATE'), 'API cannot erase audit entries');
select ok(not has_table_privilege('nexus_api','nexus.tenants','INSERT'), 'API cannot register new tenants');
select ok(not has_column_privilege('nexus_api','nexus.tickets','tenant_id','UPDATE'), 'API cannot move a ticket');
select ok(not has_column_privilege('nexus_api','nexus.profiles','id','UPDATE'), 'API cannot change identity bindings');
select ok(not has_table_privilege('nexus_api','nexus.resolution_vectors','INSERT, UPDATE'), 'only AI writes embeddings');
select ok(not has_table_privilege('nexus_ai','nexus.profiles','SELECT'), 'AI cannot read profiles');
select ok(not has_table_privilege('nexus_ai','nexus.tickets','SELECT, UPDATE'), 'AI only sees eligible resolutions');
select ok(not has_table_privilege('nexus_seed','nexus.tickets','SELECT, INSERT'), 'seeding is limited to identity fixtures');
select ok(not has_table_privilege('nexus_api','auth.sessions','SELECT'), 'API has no raw session access');
select ok(not has_function_privilege('nexus_ai','nexus.session_active(uuid, uuid)','execute'), 'AI cannot inspect sessions');
select ok(not has_function_privilege('anon','nexus.reserve(text, timestamptz, int)','execute'), 'no public function grant');
select ok(not has_table_privilege('nexus_ai','nexus.rate_buckets','UPDATE, DELETE'), 'AI cannot reset quotas');
select ok(has_function_privilege('nexus_ai','nexus.reserve(text,timestamptz,int)','execute') and
          has_function_privilege('nexus_api','nexus.reserve(text,timestamptz,int)','execute'), 'both servers can reserve quota');
select ok(has_function_privilege('nexus_api','nexus.session_active(uuid,uuid)','execute'), 'API can verify a session');
select ok(not exists (select from pg_roles where rolname in ('nexus_api','nexus_ai','nexus_seed')
                      and (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole)), 'service roles have no direct login or administrative privileges');

insert into auth.users(id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');
insert into auth.sessions(id, user_id, not_after) values
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', null),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000001', now() - interval '1 hour');
set local role nexus_seed;
insert into nexus.tenants(id, name) values ('alpha', 'First'), ('beta', 'Second');
insert into nexus.profiles(tenant_id, id, email, first_name, last_name, role, status) values
  ('alpha', '00000000-0000-4000-8000-000000000001', 'one@example.test', 'One', 'Agent', 'agent', 'active'),
  ('beta', '00000000-0000-4000-8000-000000000002', 'two@example.test', 'Two', 'Agent', 'agent', 'active'),
  ('alpha', '00000000-0000-4000-8000-000000000003', 'three@example.test', 'Three', 'Agent', 'agent', 'inactive');
reset role;
select throws_ok($$
  insert into nexus.profiles(tenant_id, id, email, first_name, last_name, role)
  values ('beta', '00000000-0000-4000-8000-000000000001', 'other@example.test', 'Other', 'User', 'admin')
$$, '23505', null, 'an Auth identity cannot join another tenant');
select ok(nexus.session_active('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011'),
          'active session matches its subject');
select ok(not nexus.session_active('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000011'),
          'a different subject cannot reuse a session');
select ok(not nexus.session_active('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000012'),
          'expired Auth session fails even when its row remains');
set local role nexus_api;
insert into nexus.revoked_sessions(tenant_id, id, subject_id, expires_at)
values ('alpha', '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001', now() + interval '1 hour');
reset role;
select ok(not nexus.session_active('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011'),
          'logout blocks a replay before Auth session cleanup');

set local role nexus_api;
insert into nexus.tickets(tenant_id, id, customer_name, customer_email, subject, description, status, resolution, assigned_to)
values ('alpha','t1','Customer','customer@example.test','Test','Issue','resolved','Fixed','00000000-0000-4000-8000-000000000001');
insert into nexus.notes(tenant_id, id, ticket_id, author_id, content)
values ('alpha', 'n1', 't1', '00000000-0000-4000-8000-000000000001', 'Call back');
insert into nexus.calls(tenant_id, id, ticket_id, agent_id, customer_name, customer_email)
values ('alpha', 'c1', 't1', '00000000-0000-4000-8000-000000000001', 'Customer', 'customer@example.test');
insert into nexus.audit(tenant_id, id, actor_id, action, entity_type, entity_id, ticket_id)
values ('alpha','a1','00000000-0000-4000-8000-000000000001','ticket.created','ticket','t1','t1'),
       ('alpha','a2','system:ai','ticket.analyzed','ticket','t1','t1');
reset role;
select throws_ok($$
  update nexus.tickets set assigned_to = '00000000-0000-4000-8000-000000000002' where tenant_id = 'alpha' and id = 't1'
$$, '23503', null, 'cannot assign a ticket across tenants');
select throws_ok($$
  update nexus.tickets set assigned_to = '00000000-0000-4000-8000-000000000003' where tenant_id = 'alpha' and id = 't1'
$$, '23503', null, 'cannot assign to an inactive profile');
select throws_ok($$
  insert into nexus.notes(tenant_id, id, ticket_id, author_id, content)
  values ('beta','n2','t1','00000000-0000-4000-8000-000000000002','Foreign ticket')
$$, '23503', null, 'notes require an existing same-tenant ticket');
select throws_ok($$
  insert into nexus.calls(tenant_id, id, ticket_id, agent_id, customer_name, customer_email)
  values ('beta','c2','t1','00000000-0000-4000-8000-000000000002','Other','other@example.test')
$$, '23503', null, 'calls require an existing same-tenant ticket');
select throws_ok($$
  insert into nexus.notes(tenant_id, id, ticket_id, author_id, content)
  values ('alpha','n3','t1','00000000-0000-4000-8000-000000000002','Foreign author')
$$, '23503', null, 'authors must belong to the same tenant');
select throws_ok($$
  insert into nexus.audit(tenant_id, id, actor_id, action, entity_type, entity_id, ticket_id)
  values ('alpha','a3','00000000-0000-4000-8000-000000000002','manual.test','ticket','t1','t1')
$$, '23503', null, 'audit cannot attribute changes to another tenant');
select throws_ok($$
  insert into nexus.audit(tenant_id, id, actor_id, action, entity_type, entity_id, ticket_id)
  values ('beta','a4','00000000-0000-4000-8000-000000000002','manual.test','ticket','t1','t1')
$$, '23503', null, 'audit cannot link a ticket in another tenant');
insert into nexus.tickets(tenant_id, id, customer_name, customer_email, subject, description)
values ('beta','t2','Other','other@example.test','Local ticket','Issue');
select throws_ok($$
  insert into nexus.audit(tenant_id, id, actor_id, action, entity_type, entity_id)
  values ('beta','a6','00000000-0000-4000-8000-000000000002','manual.test','ticket','t1')
$$, '23514', null, 'ticket audit cannot omit the ticket link');
select throws_ok($$
  insert into nexus.audit(tenant_id, id, actor_id, action, entity_type, entity_id, ticket_id)
  values ('beta','a7','00000000-0000-4000-8000-000000000002','manual.test','ticket','t1','t2')
$$, '23514', null, 'ticket audit cannot substitute an unrelated local ticket');

-- Simulate an embedding job that reads a revision and finishes after a change.
create temporary table job as select * from nexus.resolutions where tenant_id = 'alpha' and id = 't1';
set local role nexus_ai;
insert into nexus.resolution_vectors(tenant_id, id, resolution_revision, model, document_version, embedding)
select tenant_id, id, resolution_revision, 'text-embedding-3-small', 1, array_fill(0.5::real, array[1536])
from nexus.resolutions where tenant_id = 'alpha' and id = 't1';
reset role;
select throws_ok($$
  insert into nexus.resolution_vectors(tenant_id, id, resolution_revision, model, document_version, embedding)
  select 'beta', id, resolution_revision, 'text-embedding-3-small', 1, array_fill(0.5::real, array[1536]) from job
$$, '23503', null, 'a revision cannot be attached to a different tenant');
savepoint issue_edit;
update nexus.tickets set resolution = 'Try again' where tenant_id = 'alpha' and id = 't1';
select is((select count(*) from nexus.resolution_vectors where tenant_id = 'alpha'), 0::bigint, 'resolution edits remove existing vectors');
rollback to issue_edit;
select is((select count(*) from nexus.resolution_vectors where tenant_id = 'alpha'), 1::bigint, 'ticket rollback restores the original embedding');
set local role nexus_api;
insert into nexus.tickets(tenant_id, id, customer_name, customer_email, subject, description, status, resolution)
values ('beta','t1','Customer','customer@example.test','Test','Issue','resolved','Fixed');
reset role;
create temporary table closing_job as select * from nexus.resolutions where tenant_id = 'beta' and id = 't1';
insert into nexus.resolution_vectors(tenant_id, id, resolution_revision, model, document_version, embedding)
select tenant_id, id, resolution_revision, 'text-embedding-3-small', 1, array_fill(0.5::real, array[1536]) from closing_job;
set local role nexus_api;
update nexus.tickets set status = 'closed', updated_at = updated_at + interval '1 hour' where tenant_id = 'beta' and id = 't1';
reset role;
select is((select count(*) from nexus.resolution_vectors join closing_job using (tenant_id, id, resolution_revision)),
          1::bigint, 'closing alone keeps the accepted embedding');
select is((select count(*) from nexus.resolutions join closing_job using (tenant_id, id, resolution_revision, resolved_at)),
          1::bigint, 'closure preserves the indexing timestamp and eligibility');
set local role nexus_api;
update nexus.tickets set description = 'Changed' where tenant_id = 'beta' and id = 't1';
reset role;
select is((select count(*) from nexus.resolution_vectors where tenant_id = 'beta'), 0::bigint, 'editing a closed issue invalidates its vector');
select throws_ok($$
  insert into nexus.resolution_vectors(tenant_id, id, resolution_revision, model, document_version, embedding)
  select tenant_id, id, resolution_revision, 'text-embedding-3-small', 1, array_fill(0.5::real, array[1536]) from closing_job
$$, '23503', null, 'a stale completion cannot repopulate after editing');
select is((select count(*) from nexus.resolution_vectors where tenant_id = 'alpha'), 1::bigint, 'a matching ID in another tenant is untouched');
set local role nexus_api;
update nexus.tickets set status = 'reopened' where tenant_id = 'alpha' and id = 't1';
reset role;
select is((select count(*) from nexus.resolution_vectors where tenant_id = 'alpha'), 0::bigint, 'reopening deletes the embedding');
select is((select count(*) from nexus.resolutions where tenant_id = 'alpha'), 0::bigint, 'AI cannot read reopened ticket history');
update nexus.tickets set status = 'in_progress' where tenant_id = 'alpha' and id = 't1';
update nexus.tickets set status = 'resolved' where tenant_id = 'alpha' and id = 't1';
select throws_ok($$
  insert into nexus.resolution_vectors(tenant_id, id, resolution_revision, model, document_version, embedding)
  select tenant_id, id, resolution_revision, 'text-embedding-3-small', 1, array_fill(0.5::real, array[1536]) from job
$$, '23503', null, 'resolving the same text again still rejects a delayed old job');
insert into nexus.resolution_vectors(tenant_id, id, resolution_revision, model, document_version, embedding)
select tenant_id, id, resolution_revision, 'text-embedding-3-small', 1, array_fill(0.5::real, array[1536])
from nexus.resolutions where tenant_id = 'alpha' and id = 't1';
select is((select count(*) from nexus.resolution_vectors where tenant_id = 'alpha'), 1::bigint, 'current resolution has one vector before deletion');
set local role nexus_api;
delete from nexus.tickets where tenant_id = 'alpha' and id = 't1';
reset role;
select is((select count(*) from nexus.resolution_vectors where tenant_id = 'alpha'), 0::bigint, 'deleting a ticket removes its vector');
select is((select count(*) from nexus.notes where tenant_id = 'alpha' and ticket_id = 't1'), 1::bigint, 'notes survive ticket deletion');
select is((select count(*) from nexus.calls where tenant_id = 'alpha' and ticket_id = 't1'), 1::bigint, 'call history survives ticket deletion');
select is((select count(*) from nexus.audit where tenant_id = 'alpha' and ticket_id = 't1'), 2::bigint, 'audit history survives ticket deletion');
set local role nexus_api;
insert into nexus.audit(tenant_id, id, actor_id, action, entity_type, entity_id, ticket_id)
values ('alpha','a5','00000000-0000-4000-8000-000000000001','ticket.deleted','ticket','t1','t1');
reset role;
select throws_ok($$
  insert into nexus.notes(tenant_id, id, ticket_id, author_id, content)
  values ('alpha','n4','t1','00000000-0000-4000-8000-000000000001','Deleted ticket')
$$, '23503', null, 'cannot add a new note to a deleted ticket');

select ok(not nexus.reserve('test', '2026-12-20 00:00Z', 0), 'disabled quota never reserves a first slot');
select ok(not nexus.reserve('test', '2026-12-20 00:00Z', null), 'unset quota fails closed');
select ok(not nexus.reserve(null, '2026-12-20 00:00Z', 2), 'missing bucket fails closed');
select ok(not nexus.reserve('test', null, 2), 'missing window fails closed');
select ok(nexus.reserve('test', '2026-12-20 00:00Z', 2), 'first slot is available');
select ok(nexus.reserve('test', '2026-12-20 00:00Z', 2), 'last slot is available');
select ok(not nexus.reserve('test', '2026-12-20 00:00Z', 2), 'quota cannot be exceeded');
select ok(nexus.reserve('test', '2026-12-21 00:00Z', 1), 'a new window restores availability');
select ok(not nexus.reserve('test', '2026-12-20 00:00Z', 2), 'a delayed worker cannot roll the window backward');
select ok(not nexus.reserve('test', '2026-12-21 00:00Z', 1), 'the new quota is still exhausted');
select ok(nexus.reserve('other', '2026-12-21 00:00Z', 1), 'unrelated buckets are independent');
select * from finish();
rollback;
