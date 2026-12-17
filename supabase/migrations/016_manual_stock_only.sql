begin;
-- Neutralize the old stock-decrement RPC for older clients too.
-- No automatic restoration: previous adjustments require manual reconciliation.
create or replace function public.elite_confirm_order_stock(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
begin
  if auth.uid() is null then raise exception using errcode='PT401'; end if;
  if not exists(select 1 from public.orders where id=p_order_id and user_id=auth.uid()) then
    raise exception using errcode='PT404';
  end if;
  return jsonb_build_object('confirmed',false,'manual_stock',true);
end;
$$;
revoke all on function public.elite_confirm_order_stock(uuid) from public,anon;
grant execute on function public.elite_confirm_order_stock(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;