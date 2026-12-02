create function public.create_client_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.client_profiles (id, full_name, company_name, phone, website)
  values (
    new.id,
    left(new.raw_user_meta_data ->> 'full_name', 200),
    left(new.raw_user_meta_data ->> 'company_name', 200),
    left(new.raw_user_meta_data ->> 'phone', 50),
    left(new.raw_user_meta_data ->> 'website', 2048)
  );
  return new;
end;
$$;

revoke all on function public.create_client_profile() from public, anon, authenticated;

create trigger on_webworks_client_created
  after insert on auth.users
  for each row execute function public.create_client_profile();
