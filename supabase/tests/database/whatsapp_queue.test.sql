-- WhatsApp task 2: receive once, queue, retry. Spec: docs/specs/2026-12-26-wa-task-2-queue/spec.md
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(41);

delete from vault.secrets where name in ('wa_webhook_key', 'wa_work_url', 'wa_work_key');
select vault.create_secret('test-wa-key-0123456789abcdef0123456789', 'wa_webhook_key');
-- Local leftovers would be claimed too.
update public.wa_messages set work_status = 'done' where work_status in ('waiting', 'working');
update public.wa_messages set send_status = 'failed' where kind = 'alert' and send_status in ('queued', 'reserved');

create function pg_temp.k() returns text language sql as $$ select 'test-wa-key-0123456789abcdef0123456789' $$;
create function pg_temp.m(p_from text, p_id text, p_body text) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'from', p_from, 'kind', 'text', 'body', p_body);
$$;
create function pg_temp.claim() returns jsonb language sql as $$ select public.wa_claim_inbound(pg_temp.k(), 50) $$;
create function pg_temp.st(p_id text) returns text language sql security definer as $$
  select work_status from public.wa_messages where wa_message_id = p_id;
$$;
create function pg_temp.mid(p_id text) returns uuid language sql security definer as $$
  select id from public.wa_messages where wa_message_id = p_id;
$$;
create function pg_temp.done(p_id text, p_attempt integer, p_ok boolean, p_retry boolean) returns text language sql as $$
  select public.wa_inbound_done(pg_temp.k(), pg_temp.mid(p_id), p_attempt, p_ok, 'e', p_retry);
$$;
create function pg_temp.due(p_id text) returns void language sql security definer as $$
  update public.wa_messages set next_try_at = now() where wa_message_id = p_id;
$$;
create function pg_temp.wait_min(p_id text) returns numeric language sql security definer as $$
  select extract(epoch from next_try_at - now()) / 60 from public.wa_messages where wa_message_id = p_id;
$$;

-- ---------- who may call what ----------
select is(has_function_privilege('anon', f, 'execute'), false, f || ': not for the app')
from unnest(array['public.wa_inbound(text,text,text,text,text)', 'public.wa_tick()', 'public.wa_backoff(integer)']) f;
set local role anon;
select throws_ok($$ select public.wa_receive('no', '[]') $$, '42501', 'Not allowed', 'receive needs the key');
select throws_ok($$ select public.wa_claim_inbound('no', 1) $$, '42501', 'Not allowed', 'claim needs the key');
select throws_ok($$ select public.wa_inbound_done('no', null, 1, true, '', false) $$, '42501', 'Not allowed', 'done needs the key');
select throws_ok($$ select public.wa_reserve_reply('no', null, 'x') $$, '42501', 'Not allowed', 'a reply needs the key');
select throws_ok($$ select public.wa_receive(pg_temp.k(), '{}') $$, '22023', 'Bad messages', 'a list only');

-- ---------- save once ----------
select is(public.wa_receive(pg_temp.k(), jsonb_build_array(
  pg_temp.m('919500000001', 'a1', 'one'), pg_temp.m('919500000001', 'a1', 'one'),
  pg_temp.m('919500000002', 'b1', 'hi'), pg_temp.m('919500000001', 'a2', 'two'))), 3, 'a repeat inside one delivery is saved once');
select is(public.wa_receive(pg_temp.k(), jsonb_build_array(pg_temp.m('919500000001', 'a1', 'one'))), 0, 'and in a later one');
select is(public.wa_receive(pg_temp.k(), jsonb_build_array(
  pg_temp.m('bad', 'x1', 'hi'), pg_temp.m('919500000003', 'c1', 'hi'), '{"id": 5}'::jsonb)), 1, 'unreadable messages do not block the rest');
select is(pg_temp.st('a2'), 'waiting', 'saved messages wait in the queue');

-- ---------- order ----------
select set_config('t.c', pg_temp.claim()::text, true);
select is((select jsonb_agg(x ->> 'from') from jsonb_array_elements(current_setting('t.c')::jsonb) x),
  '["919500000001", "919500000002", "919500000003"]'::jsonb, 'different people side by side, one message each');
select is(current_setting('t.c')::jsonb -> 0 ->> 'id', pg_temp.mid('a1')::text, 'the oldest first');
select is(current_setting('t.c')::jsonb -> 0 -> 'outcome' ->> 'result', 'unknown', 'with what was decided on arrival');
select is(pg_temp.claim(), '[]'::jsonb, 'a second worker gets nothing, not even the next message of the same person');
select is(pg_temp.done('a1', 1, true, false), 'done', 'first one handled');
select is(jsonb_array_length(pg_temp.claim()), 1, 'then their second');
select is(pg_temp.st('a2'), 'working', 'is being worked on');

-- ---------- retries ----------
select is(pg_temp.done('b1', 1, false, true), 'waiting', 'a temporary failure waits');
select is(pg_temp.wait_min('b1'), 1::numeric, '1 minute');
select is(pg_temp.claim(), '[]'::jsonb, 'not before');
select pg_temp.due('b1');
select is(jsonb_array_length(pg_temp.claim()), 1, 'second try');
select is(pg_temp.done('b1', 1, true, false), null, 'a worker that lost its claim cannot report on it');
select pg_temp.done('b1', 2, false, true);
select is(pg_temp.wait_min('b1'), 5::numeric, 'then 5 minutes');
select pg_temp.due('b1');
select pg_temp.claim();
select pg_temp.done('b1', 3, false, true);
select is(pg_temp.wait_min('b1'), 30::numeric, 'then 30 minutes');
select pg_temp.due('b1');
select pg_temp.claim();
select is(pg_temp.done('b1', 4, false, true), 'failed', 'then it is given up');
select is(pg_temp.done('c1', 1, false, false), 'failed', 'a permanent failure is not tried again');
-- a2's worker died.
select pg_temp.due('a2');
select is(pg_temp.claim() -> 0 ->> 'attempt', '2', 'a dead worker''s message is picked up again');
set local role postgres;
update public.wa_messages set created_at = now() - interval '25 hours', next_try_at = now() where wa_message_id = 'a2';
set local role anon;
select is(pg_temp.claim(), '[]'::jsonb, 'nothing is sent once the 24 hours are over');
select is(pg_temp.st('a2'), 'failed', 'and it is closed');

-- ---------- one reply per message ----------
select public.wa_receive(pg_temp.k(), jsonb_build_array(pg_temp.m('919500000004', 'd1', 'hi')));
select set_config('t.r', public.wa_reserve_reply(pg_temp.k(), pg_temp.mid('d1'), 'x') ->> 'id', true);
select is(public.wa_reserve_reply(pg_temp.k(), pg_temp.mid('d1'), 'x') ->> 'reason', 'unsure', 'unclear whether it went out: not again');
select public.wa_reply_result(pg_temp.k(), current_setting('t.r')::uuid, '', false);
select is(public.wa_reserve_reply(pg_temp.k(), pg_temp.mid('d1'), 'x') ->> 'id', current_setting('t.r'), 'clearly failed: the same reply is tried again');
select public.wa_reply_result(pg_temp.k(), current_setting('t.r')::uuid, 'wamid.d', true);
select is(public.wa_reserve_reply(pg_temp.k(), pg_temp.mid('d1'), 'x') ->> 'reason', 'already_sent', 'sent: not again');

-- ---------- the scheduler ----------
set local role postgres;
select is(public.wa_tick(), 'off', 'nothing is called until the address is set');
select vault.create_secret('https://example.test/api/wa/work', 'wa_work_url');
select vault.create_secret('test-work-key-0123456789abcdef0123456789', 'wa_work_key');
select set_config('t.n', (select count(*) from net.http_request_queue)::text, true);
select is(public.wa_tick(), 'called', 'something waiting: the app is woken');
select is((select count(*) from net.http_request_queue) - current_setting('t.n')::bigint, 1::bigint, 'with one call');
select is((select convert_from(body, 'utf8') from net.http_request_queue where url = 'https://example.test/api/wa/work'), '{}', 'that carries no data');
update public.wa_messages set work_status = 'done' where wa_message_id = 'd1';
select is(public.wa_tick(), 'idle', 'nothing waiting: no call');
select is((select count(*)::int from cron.job where active and jobname in ('wa-tick', 'wa-purge-old-text', 'cron-history')), 3, 'the jobs are scheduled');
select is((select schedule from cron.job where jobname = 'wa-tick'), '* * * * *', 'every minute');

select * from finish();
rollback;
