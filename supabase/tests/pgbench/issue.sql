\set n random(1, 1000000000)
select t.at('2027-01-16 12:00:00-03');
set role anon;
select public.issue_ticket_online('barbearia-a', 'Cliente ' || :n, null, gen_random_uuid());
reset role;
