begin;
-- Historical dates are unknown: keep them NULL rather than inventing arrivals.
alter table public.products add column created_at timestamptz;
alter table public.products alter column created_at set default now();
create index products_created_at_idx on public.products(created_at desc) where is_active;
notify pgrst, 'reload schema';
commit;