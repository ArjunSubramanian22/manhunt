-- HUNT does not ship fake players. Create a game from the app after anonymous auth is enabled.
-- This query only checks that the public API functions exist.

select proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by proname;
