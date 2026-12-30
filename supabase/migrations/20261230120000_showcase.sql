-- Synthetic examples only. Neither role has access to guest or customer data.
create role nexus_showcase nologin;
create role nexus_showcase_seed nologin;
grant nexus_showcase, nexus_showcase_seed to postgres with inherit false, set true;
grant usage on schema nexus to nexus_showcase, nexus_showcase_seed;
grant usage on schema extensions to nexus_showcase_seed;

create table nexus.showcase_items (
  dataset text not null,
  kind text not null check (kind in ('query','fix')),
  id text not null,
  subject text not null,
  body text not null,
  model text not null default 'text-embedding-3-small',
  embedding extensions.vector(1536),
  primary key (dataset, id)
);
grant select, insert on nexus.showcase_items to nexus_showcase_seed;

-- Exact search over sixteen documents. Retain individual ranks for offline evaluation.
create function nexus.showcase_search(query_id text, dataset text)
returns table (id text, subject text, body text, keyword_rank bigint, vector_rank bigint,
               rrf double precision, code_match boolean, final_rank bigint)
language sql stable security definer set search_path = '' as $$
  with terms as (
    select i.embedding, i.model, to_tsvector('simple',i.subject || ' ' || i.body) as words
    from nexus.showcase_items i where i.dataset = $2 and i.kind = 'query' and i.id = $1
  ), q as (
    select t.*, (select string_agg(quote_literal(w),' | ')::tsquery
                 from unnest(tsvector_to_array(t.words)) w) as expr,
      array(select w from unnest(tsvector_to_array(t.words)) w where w ~ '^[a-z]+[0-9]+$') as codes
    from terms t
  ), fixes as (
    select i.*, to_tsvector('simple',i.subject || ' ' || i.body) as words
    from nexus.showcase_items i where i.dataset = $2 and i.kind = 'fix'
  ), lexical as (
    select f.id, row_number() over (order by ts_rank_cd(f.words,q.expr) desc, f.id) as kr
    from fixes f cross join q where f.words @@ q.expr order by kr limit 10
  ), dense as (
    select f.id, row_number() over (order by f.embedding operator(extensions.<=>) q.embedding, f.id) as vr
    from fixes f cross join q
    where f.embedding is not null and q.embedding is not null
      and f.model = q.model and q.model = 'text-embedding-3-small'
    order by vr limit 10
  ), fused as (
    select f.id, f.subject, f.body, kr, vr,
      coalesce(1::float8 / (60 + kr),0) + coalesce(1::float8 / (60 + vr),0) as score,
      q.codes && tsvector_to_array(f.words) as exact_code
    from lexical full join dense using (id) join fixes f using (id) cross join q
  )
  select x.*, row_number() over (order by x.exact_code desc, x.score desc, x.id) as position
  from fused x order by position
$$;
revoke all on function nexus.showcase_search(text,text) from public, anon, authenticated, service_role;
grant execute on function nexus.showcase_search(text,text) to nexus_showcase, nexus_showcase_seed;

-- Keep the claim even on provider failure. Never store visitor data.
create table nexus.showcase_state (
  case_id text primary key check (case_id in ('payment','signin')),
  claim_day date,
  dataset text,
  result jsonb
);
insert into nexus.showcase_state(case_id) values ('payment'), ('signin');

-- The exception block is a subtransaction. A denied daily reservation also
-- rolls back the minute increment. All other errors propagate to the caller.
create function nexus.showcase_reserve_at(stamp timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not nexus.reserve('showcase:minute',date_trunc('minute',stamp,'UTC'),4)
    or not nexus.reserve('showcase:day',date_trunc('day',stamp,'UTC'),10) then
    raise sqlstate 'P0429';
  end if;
  return true;
exception when sqlstate 'P0429' then
  return false;
end
$$;

revoke all on function nexus.showcase_reserve_at(timestamptz) from public, anon, authenticated, service_role;

create function nexus.showcase_reserve_index() returns boolean
language sql security definer set search_path = '' as $$
  select nexus.showcase_reserve_at(clock_timestamp())
$$;

create function nexus.showcase_claim(case_id text, dataset text)
returns table(state text, day_key text, cached_result jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  prior nexus.showcase_state;
  stamp timestamptz;
  today date;
begin
  select s.* into prior from nexus.showcase_state s where s.case_id=$1 for update;
  -- Sample only once after acquiring the lock, including at UTC midnight.
  stamp := clock_timestamp();
  today := (stamp at time zone 'UTC')::date;
  state := 'unavailable';
  day_key := today::text;
  if prior.case_id is not null and $2 is not null then
    if prior.claim_day=today and prior.dataset=$2 and prior.result is not null then
      state := 'cached';
      cached_result := prior.result;
    elsif prior.claim_day is null or prior.claim_day < today then
      if nexus.showcase_reserve_at(stamp) then
        update nexus.showcase_state s set claim_day=today,dataset=$2,result=null where s.case_id=$1;
        state := 'claimed';
      end if;
    end if;
  end if;
  return next;
end
$$;

create function nexus.showcase_finish(case_id text, dataset text, claim_day date, result jsonb)
returns boolean language sql security definer set search_path = '' as $$
  with saved as (
    update nexus.showcase_state s set result=$4
    where s.case_id=$1 and s.dataset=$2 and s.claim_day=$3 and s.result is null
      and $3 = (clock_timestamp() at time zone 'UTC')::date and $4 is not null
    returning 1
  ) select exists(select from saved)
$$;
revoke all on function nexus.showcase_claim(text,text), nexus.showcase_finish(text,text,date,jsonb),
  nexus.showcase_reserve_index() from public, anon, authenticated, service_role;
grant execute on function nexus.showcase_claim(text,text), nexus.showcase_finish(text,text,date,jsonb)
  to nexus_showcase;
grant execute on function nexus.showcase_reserve_index() to nexus_showcase_seed;
