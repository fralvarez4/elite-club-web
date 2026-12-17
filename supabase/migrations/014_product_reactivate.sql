begin;
create function public.elite_admin_activate_product(p_id text)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_retry integer;
  v_product public.products%rowtype;
begin
  perform elite_security.actor(true);
  v_retry := elite_security.consume('admin_write');
  if v_retry > 0 then return elite_security.failure(429, v_retry); end if;
  begin
    if nullif(btrim(p_id),'') is null or length(p_id)>200 then raise exception using errcode='PT400'; end if;
    update public.products set is_active=true where id=p_id returning * into v_product;
    if not found then raise exception using errcode='PT404'; end if;
    return to_jsonb(v_product);
  exception when others then return elite_security.business_failure(SQLSTATE);
  end;
end;
$$;
revoke all on function public.elite_admin_activate_product(text) from public, anon;
grant execute on function public.elite_admin_activate_product(text) to authenticated;
notify pgrst, 'reload schema';
commit;