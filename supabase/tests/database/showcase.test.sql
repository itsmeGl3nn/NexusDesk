begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();
select ok(not has_table_privilege(role_name,'nexus.showcase_items','select'), role_name || ' cannot read samples')
from unnest(array['anon','authenticated','nexus_guest','nexus_showcase']) role_name;
select ok(not has_function_privilege('nexus_guest','nexus.showcase_search(text,text)','execute'), 'guest cannot invoke search');
select ok(not has_table_privilege('nexus_showcase','nexus.tickets','select'), 'no ticket access');

insert into nexus.showcase_items(dataset, kind, id, subject, body, embedding)
select 'test','query','payment','E4021','card',array_fill(1::real,array[1536])::vector;
insert into nexus.showcase_items(dataset,kind,id,subject,body,embedding) values
('test','fix','fix-01','E4021','unrelated',null),
('test','fix','fix-02','E40210','card',array_fill(1::real,array[1536])::vector),
('test','fix','fix-03','different','topic',array_fill(1::real,array[1536])::vector),
('test','fix','fix-04','different','topic',array_fill(1::real,array[1536])::vector),
('old','fix','fix-05','E4021','card',null);

create temp table hits as select * from nexus.showcase_search('payment','test');
select is((select count(*) from hits),4::bigint,'only matching dataset and one row per fix');
select is((select id from hits where final_rank=1),'fix-01','whole error code beats a lookalike');
select ok((select not code_match and vector_rank=1 and keyword_rank is not null from hits where id='fix-02'),'both lists, exact token required');
select ok((select vector_rank is null and rrf > 0 from hits where id='fix-01'),'keyword only');
select ok((select keyword_rank is null and vector_rank=2 and abs(rrf-1.0/62)<0.000001 from hits where id='fix-03'),'vector-only tie by ID');
select is_empty($$select * from nexus.showcase_search('missing','test')$$,'missing query');
select ok(not has_function_privilege('nexus_showcase','nexus.showcase_reserve_index()','execute'),'no public indexing');
select ok(not has_function_privilege('nexus_guest','nexus.showcase_claim(text,text)','execute'),'no guest claims');
delete from nexus.rate_buckets where bucket like 'showcase:%';
select ok(nexus.showcase_reserve_index(), 'index slot ' || i) from generate_series(1,4) i;
select ok(not nexus.showcase_reserve_index(),'fifth request denied');
update nexus.rate_buckets set window_start=window_start-interval '1 minute' where bucket='showcase:minute';
select ok(nexus.showcase_reserve_index(), 'new minute');
select is((select used from nexus.rate_buckets where bucket='showcase:day'),5,'same day');
-- In this transaction only, force reservation at the UTC boundary. Both
-- counters must use the exact value supplied by the locked case claim.
delete from nexus.rate_buckets where bucket like 'showcase:%';
select ok(nexus.showcase_reserve_at('2030-12-31 23:59:59.999999+00'), 'last instant of the year');
select is((select window_start from nexus.rate_buckets where bucket='showcase:day'),
  '2030-12-31 00:00+00'::timestamptz, 'use claim day for quota');
select ok(nexus.showcase_reserve_at('2031-01-01 00:00:00+00'), 'first instant of next year');
select is((select sum(used) from nexus.rate_buckets where bucket like 'showcase:%'),2::bigint,'both windows reset together');
select ok(not has_function_privilege('nexus_showcase','nexus.showcase_reserve_at(timestamptz)','execute'),'caller cannot supply an artificial reservation time');
select * from finish();
rollback;
