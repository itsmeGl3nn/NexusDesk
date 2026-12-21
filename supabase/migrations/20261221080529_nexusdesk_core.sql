-- Use separate server logins provisioned outside the migration.
create role nexus_api nologin;
create role nexus_ai nologin;
create role nexus_seed nologin;

create extension if not exists vector with schema extensions;
create schema nexus;
revoke all on schema nexus from public, anon, authenticated, service_role;
alter default privileges in schema nexus revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema nexus revoke all on functions from public, anon, authenticated, service_role;

create table nexus.tenants (
  id text primary key,
  name text not null,
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now()
);

create table nexus.profiles (
  tenant_id text not null references nexus.tenants,
  id uuid not null unique references auth.users(id),
  email text not null unique,
  first_name text not null,
  last_name text not null,
  role text not null check (role in ('admin','supervisor','agent')),
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  primary key (tenant_id, id)
);

create table nexus.revoked_sessions (
  tenant_id text not null,
  id uuid not null,
  subject_id uuid not null,
  expires_at timestamptz not null,
  primary key (tenant_id, id),
  foreign key (tenant_id, subject_id) references nexus.profiles
);

-- Membership, role and tenant status are checked separately on every request.
create function nexus.session_active(subject_id uuid, session_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from auth.sessions s
    where s.user_id = $1 and s.id = $2
      and (s.not_after is null or s.not_after > now())
      and not exists (
        select from nexus.revoked_sessions r
        where r.subject_id = $1 and r.id = $2 and r.expires_at > now()
      )
  );
$$;

create table nexus.tickets (
  tenant_id text not null references nexus.tenants,
  id text not null,
  customer_name text not null,
  customer_email text not null,
  subject text not null,
  description text not null,
  priority text check (priority in ('low','medium','high','urgent')),
  category text check (category in ('technical','billing','account','general')),
  triage_reason text,
  sentiment text check (sentiment in ('positive','neutral','negative')),
  sentiment_score int check (sentiment_score between 0 and 100),
  sentiment_reason text,
  previous_sentiment_score int check (previous_sentiment_score between 0 and 100),
  escalation_risk int check (escalation_risk between 0 and 100),
  escalation_reason text,
  sla_due_at timestamptz,
  resolution text,
  assigned_to uuid,
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed','reopened')),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  primary key (tenant_id, id),
  foreign key (tenant_id, assigned_to) references nexus.profiles
);

-- Hold the profile through the assigning transaction, including concurrent deactivation.
create function nexus.check_assignee() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or old.assigned_to is distinct from new.assigned_to) then
    perform from nexus.profiles
    where tenant_id = new.tenant_id and id = new.assigned_to and status = 'active' for share;
    if not found then
      raise foreign_key_violation using message = 'Expected an active assignee in the ticket tenant';
    end if;
  end if;
  return new;
end;
$$;

create trigger check_assignee before insert or update of assigned_to on nexus.tickets
for each row execute function nexus.check_assignee();

-- Retain only the identifier after deletion so history can still reference it.
create table nexus.ticket_ids (
  tenant_id text not null references nexus.tenants,
  id text not null,
  primary key (tenant_id, id)
);

create function nexus.record_ticket_id() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into nexus.ticket_ids values (new.tenant_id, new.id);
  return new;
end;
$$;

create trigger record_ticket_id after insert on nexus.tickets
for each row execute function nexus.record_ticket_id();

create table nexus.notes (
  tenant_id text not null,
  id text not null,
  ticket_id text not null,
  author_id uuid not null,
  content text not null,
  version int not null default 1 check (version > 0),
  created_at timestamptz(3) not null default now(),
  updated_at timestamptz(3) not null default now(),
  primary key (tenant_id, id),
  foreign key (tenant_id, ticket_id) references nexus.ticket_ids,
  foreign key (tenant_id, author_id) references nexus.profiles
);

create table nexus.calls (
  tenant_id text not null,
  id text not null,
  ticket_id text not null,
  agent_id uuid not null,
  customer_name text not null,
  customer_email text not null,
  status text not null default 'active' check (status in ('active','ended')),
  simulated boolean not null default true check (simulated),
  started_at timestamptz(3) not null default now(),
  ended_at timestamptz(3),
  duration_seconds int check (duration_seconds >= 0),
  primary key (tenant_id, id),
  foreign key (tenant_id, ticket_id) references nexus.ticket_ids,
  foreign key (tenant_id, agent_id) references nexus.profiles
);

create function nexus.require_live_ticket() returns trigger language plpgsql set search_path = '' as $$
begin
  perform from nexus.tickets where tenant_id = new.tenant_id and id = new.ticket_id for key share;
  if not found then
    raise foreign_key_violation using message = 'Expected a live ticket in this tenant';
  end if;
  return new;
end;
$$;

create trigger note_ticket before insert or update of ticket_id, tenant_id on nexus.notes
for each row execute function nexus.require_live_ticket();
create trigger call_ticket before insert or update of ticket_id, tenant_id on nexus.calls
for each row execute function nexus.require_live_ticket();

create table nexus.audit (
  tenant_id text not null references nexus.tenants,
  id text not null,
  actor_id text not null,
  actor_profile uuid generated always as (nullif(actor_id, 'system:ai')::uuid) stored,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  ticket_id text,
  details jsonb,
  created_at timestamptz(3) not null default now(),
  primary key (tenant_id, id),
  check (entity_type <> 'ticket' or (ticket_id is not null and ticket_id = entity_id)),
  foreign key (tenant_id, actor_profile) references nexus.profiles,
  foreign key (tenant_id, ticket_id) references nexus.ticket_ids
);
create index audit_by_time on nexus.audit (tenant_id, created_at, id);

-- Only the current, eligible document is readable by the indexing service.
create table nexus.resolutions (
  tenant_id text not null,
  id text not null,
  resolution_revision uuid not null default gen_random_uuid(),
  customer_email text not null,
  subject text not null,
  description text not null,
  resolution text not null,
  resolved_at timestamptz(3) not null,
  primary key (tenant_id, id),
  unique (tenant_id, id, resolution_revision),
  foreign key (tenant_id, id) references nexus.tickets on delete cascade
);

create table nexus.resolution_vectors (
  tenant_id text not null,
  id text not null,
  resolution_revision uuid not null,
  model text not null check (btrim(model) <> ''),
  document_version int not null check (document_version > 0),
  embedding extensions.vector(1536) not null,
  primary key (tenant_id, id),
  foreign key (tenant_id, id, resolution_revision)
    references nexus.resolutions (tenant_id, id, resolution_revision) on delete cascade
);

-- Replacing the document cascades to its vector. A delayed job can only
-- reference the exact revision it read, even if identical text is reused.
create function nexus.sync_resolution() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if (old.status in ('resolved','closed')) = (new.status in ('resolved','closed'))
       and (old.customer_email, old.subject, old.description, old.resolution)
         is not distinct from (new.customer_email, new.subject, new.description, new.resolution) then
      return new;
    end if;
    delete from nexus.resolutions where tenant_id = new.tenant_id and id = new.id;
  end if;
  if new.status in ('resolved','closed') and btrim(new.resolution) <> '' then
    insert into nexus.resolutions (tenant_id, id, customer_email, subject, description, resolution, resolved_at)
    values (new.tenant_id, new.id, new.customer_email, new.subject, new.description, new.resolution, new.updated_at);
  end if;
  return new;
end;
$$;

create trigger sync_resolution after insert or update on nexus.tickets
for each row execute function nexus.sync_resolution();

-- One row per bucket. ON CONFLICT serializes reservations on the same key.
create table nexus.rate_buckets (
  bucket text primary key,
  window_start timestamptz not null,
  used int not null check (used > 0)
);

create function nexus.reserve(bucket text, window_start timestamptz, ceiling int)
returns boolean language sql volatile security definer set search_path = '' as $$
  with slot as (
    insert into nexus.rate_buckets as current_bucket (bucket, window_start, used)
    select $1, $2, 1 where btrim($1) <> '' and isfinite($2) and $3 > 0
    on conflict (bucket) do update
      set window_start = excluded.window_start,
          used = case when current_bucket.window_start < excluded.window_start
                      then 1 else current_bucket.used + 1 end
      where current_bucket.window_start < excluded.window_start
         or (current_bucket.window_start = excluded.window_start and current_bucket.used < $3)
    returning 1
  )
  select exists (select from slot);
$$;

-- Explicitly remove PostgreSQL's built-in PUBLIC EXECUTE and any inherited grants.
revoke all on all functions in schema nexus from public, anon, authenticated, service_role;
revoke all on all tables in schema nexus from public, anon, authenticated, service_role;
grant usage on schema nexus to nexus_api, nexus_ai, nexus_seed;
grant usage on schema extensions to nexus_ai;
grant execute on function nexus.reserve(text, timestamptz, int) to nexus_api, nexus_ai;
grant execute on function nexus.session_active(uuid, uuid) to nexus_api;

grant select, insert, update (name, status, updated_at) on nexus.tenants to nexus_seed;
grant select on nexus.tenants to nexus_api;
grant select, insert, update (first_name, last_name, role, status, updated_at) on nexus.profiles to nexus_api, nexus_seed;
grant select, insert on nexus.revoked_sessions, nexus.audit to nexus_api;
grant select, insert, delete, update (
  customer_name, customer_email, subject, description, priority, category, triage_reason,
  sentiment, sentiment_score, sentiment_reason, previous_sentiment_score, escalation_risk,
  escalation_reason, sla_due_at, resolution, assigned_to, status, updated_at
) on nexus.tickets to nexus_api;
grant select, insert, delete, update (content, version, updated_at) on nexus.notes to nexus_api;
grant select, insert, update (status, ended_at, duration_seconds) on nexus.calls to nexus_api;

grant select on nexus.resolutions to nexus_ai;
grant select, insert, update (resolution_revision, model, document_version, embedding)
  on nexus.resolution_vectors to nexus_ai;
