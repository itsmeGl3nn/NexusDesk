-- Browsers never receive a database credential. The API switches to this
-- restricted role for the duration of one transaction, including on Supavisor.
create role nexus_guest nologin;
grant nexus_guest to postgres with inherit false, set true;
grant usage on schema nexus to nexus_guest;

-- Keep Auth as the identity provider for every non-guest. Guest workspaces
-- have exactly one profile, no email address and no login or signup flow.
alter table nexus.profiles add column guest boolean not null default false;
alter table nexus.profiles
  add column auth_id uuid generated always as (case when not guest then id end) stored
    references auth.users(id),
  add constraint profile_identity check (
    (not guest and email is not null and tenant_id not like 'guest:%') or
    (guest and tenant_id = 'guest:' || id::text and role = 'supervisor' and email is null)
  );
alter table nexus.profiles drop constraint profiles_id_fkey, alter column email drop not null;

create table nexus.guest_sessions (
  key_hash text primary key check (key_hash ~ '^[a-f0-9]{64}$'),
  tenant_id text not null unique,
  profile_id uuid not null unique,
  created_at timestamptz not null default now(),
  check (tenant_id = 'guest:' || profile_id::text),
  foreign key (tenant_id, profile_id) references nexus.profiles
);
revoke all on nexus.guest_sessions from public, anon, authenticated, service_role, nexus_guest;

-- Resolve scope from a high-entropy cookie digest, never a caller-provided
-- profile or tenant ID. Clearing local settings is automatic on commit/rollback.
create function nexus.guest_scope() returns text
language sql stable security definer set search_path = '' as $$
  select s.tenant_id from nexus.guest_sessions s
    join nexus.tenants t on t.id = s.tenant_id
    join nexus.profiles p on p.tenant_id = s.tenant_id and p.id = s.profile_id
    where s.key_hash = current_setting('nexus.guest_key', true)
      and p.guest and p.status = 'active' and t.status = 'active'
$$;

create function nexus.open_guest(digest text, provision boolean)
returns table (tenant_id text, id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  workspace text;
begin
  if digest is null or digest !~ '^[a-f0-9]{64}$' then
    raise invalid_parameter_value using message = 'Invalid session';
  end if;
  perform set_config('nexus.guest_key', digest, true);
  if provision then
    actor := gen_random_uuid();
    workspace := 'guest:' || actor::text;
    insert into nexus.tenants(id, name) values (workspace, 'Guest workspace');
    insert into nexus.profiles (tenant_id, id, first_name, last_name, role, guest)
      values (workspace, actor, 'Guest', '', 'supervisor', true);
    insert into nexus.guest_sessions (key_hash, tenant_id, profile_id)
      values (digest, workspace, actor);
  end if;
  return query select s.tenant_id, s.profile_id from nexus.guest_sessions s
    where s.key_hash = digest and s.tenant_id = nexus.guest_scope() for key share;
end;
$$;

-- A visitor can explicitly erase only the workspace matching their cookie.
-- No sample restore, scheduled deletes or access to normal account data.
create function nexus.erase_guest() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  scope text := nexus.guest_scope();
begin
  if scope is null then return false; end if;
  delete from nexus.guest_sessions where tenant_id = scope;
  if not found then return false; end if;
  delete from nexus.audit where tenant_id = scope;
  delete from nexus.notes where tenant_id = scope;
  delete from nexus.calls where tenant_id = scope;
  delete from nexus.tickets where tenant_id = scope;
  delete from nexus.ticket_ids where tenant_id = scope;
  delete from nexus.profiles where tenant_id = scope and guest;
  delete from nexus.tenants where id = scope;
  return true;
end;
$$;

revoke all on function nexus.guest_scope(), nexus.open_guest(text, boolean), nexus.erase_guest()
  from public, anon, authenticated, service_role;
grant execute on function nexus.guest_scope(), nexus.open_guest(text, boolean), nexus.erase_guest(),
  nexus.reserve(text,timestamptz,int) to nexus_guest;

-- Keep profile row locks in the existing trigger without giving guests any
-- direct profile privileges. Its search path is fixed in the first migration.
alter function nexus.check_assignee() security definer;
grant select, insert, delete, update (customer_name, customer_email, subject, description,
  sla_due_at, resolution, assigned_to, status, updated_at) on nexus.tickets to nexus_guest;
grant select, insert, delete, update (content, version, updated_at) on nexus.notes to nexus_guest;
grant select, insert, update (status, ended_at, duration_seconds) on nexus.calls to nexus_guest;
grant select, insert on nexus.audit to nexus_guest;

do $$
declare
  entity text;
begin
  foreach entity in array array['tickets','notes','calls','audit'] loop
    execute format('alter table nexus.%I enable row level security', entity);
    execute format('create policy guest_workspace on nexus.%I to nexus_guest
      using (tenant_id = (select nexus.guest_scope()))
      with check (tenant_id = (select nexus.guest_scope()))', entity);
    execute format('create policy workspace_api on nexus.%I to nexus_api
      using (tenant_id not like ''guest:%%'') with check (tenant_id not like ''guest:%%'')', entity);
  end loop;
end;
$$;

create index tickets_by_time on nexus.tickets (tenant_id, created_at, id);
create index notes_by_ticket on nexus.notes (tenant_id, ticket_id, created_at, id);
create index calls_by_time on nexus.calls (tenant_id, started_at, id);
create index calls_by_ticket on nexus.calls (tenant_id, ticket_id, started_at, id);
create unique index one_active_guest_call on nexus.calls (tenant_id, ticket_id, agent_id)
  where status = 'active' and tenant_id like 'guest:%';
