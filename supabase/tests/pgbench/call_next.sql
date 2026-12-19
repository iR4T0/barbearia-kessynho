select t.at('2027-01-16 12:00:00-03');
select t.claims('{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}');
set role authenticated;
select t.try_call_next(:shop);
reset role;
