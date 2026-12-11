begin;

-- The repair guide table was granted select/insert/update only. Deleting a custom service
-- runs as the service role, so it also needs delete (this fixed error 42501).
grant delete on public.repair_guide to service_role;

notify pgrst, 'reload schema';

commit;
