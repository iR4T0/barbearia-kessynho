select t.at('2027-01-16 12:05:00-03');
set role anon;
select t.try_issue('same_request', 'barbearia-a', 'Duplo Clique', null, '99999999-9999-9999-9999-999999999999');
reset role;
