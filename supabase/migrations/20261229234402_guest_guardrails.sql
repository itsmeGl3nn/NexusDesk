-- Existing cookies are subject to the same fixed deadline as new sessions.
-- Expiration revokes access. It does not destroy existing visitor records.
create function nexus.guest_session_seconds() returns integer
language sql immutable set search_path = '' as $$ select 86400 $$;
revoke all on function nexus.guest_session_seconds() from public, anon, authenticated, service_role;
grant execute on function nexus.guest_session_seconds() to nexus_guest;

create or replace function nexus.guest_scope() returns text
language sql stable security definer set search_path = '' as $$
  select s.tenant_id from nexus.guest_sessions s
    join nexus.tenants t on t.id = s.tenant_id
    join nexus.profiles p on p.tenant_id = s.tenant_id and p.id = s.profile_id
    where s.key_hash = current_setting('nexus.guest_key', true)
      and s.created_at + make_interval(secs => nexus.guest_session_seconds()) > statement_timestamp()
      and p.guest and p.status = 'active' and t.status = 'active'
$$;

-- The trigger runs as the owner. Skip guest input before any copy occurs.
create or replace trigger sync_resolution after insert or update on nexus.tickets
for each row when (new.tenant_id not like 'guest:%')
execute function nexus.sync_resolution();

-- Protect historical copies and block AI vector writes for guest workspaces.
alter table nexus.resolutions enable row level security;
create policy private_resolutions on nexus.resolutions for select to nexus_ai
  using (tenant_id not like 'guest:%');
alter table nexus.resolution_vectors enable row level security;
create policy private_vectors on nexus.resolution_vectors to nexus_ai
  using (tenant_id not like 'guest:%') with check (tenant_id not like 'guest:%');
