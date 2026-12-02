-- Only the server service role may resolve badge runtime secrets.
grant usage on schema vault to service_role;
grant select on vault.decrypted_secrets to service_role;
create function public.badge_runtime_config()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb)
  from vault.decrypted_secrets
  where name in ('badge_admin_password', 'badge_resend_api_key');
$$;
revoke all on function public.badge_runtime_config() from public, anon, authenticated;
grant execute on function public.badge_runtime_config() to service_role;
