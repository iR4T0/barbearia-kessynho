select t.at('2027-01-16 12:05:00-03');
set role anon;
select t.try_issue('same_phone', 'barbearia-a', 'Mesma Pessoa', '71977770001', gen_random_uuid());
reset role;
