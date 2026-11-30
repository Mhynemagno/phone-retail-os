begin;
select plan(3);

select has_extension('pgtap');

select isnt(tests.create_user('a@test.local'), null, 'create_user returns an id');

select tests.authenticate_as(tests.user_id('a@test.local'));
select is(auth.uid(), tests.user_id('a@test.local'), 'authenticate_as sets auth.uid()');

select * from finish();
rollback;
