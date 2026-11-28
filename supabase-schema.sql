-- AMINOS MARKET: independent catalog database
-- Safe to re-run: every statement is idempotent and no existing products, users or settings are deleted.
create extension if not exists pgcrypto;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','manager','catalog_editor','viewer')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (category in ('المنظفات','التموين','الشيبس والشوكولاتة')),
  size text,
  price numeric(12,2) check (price is null or price >= 0),
  image_url text,
  visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings(key,value) values
 ('prices_visible','false'::jsonb),
 ('whatsapp_enabled','false'::jsonb)
on conflict (key) do nothing;

-- Role of the signed-in user (null for visitors / inactive staff).
create or replace function public.current_admin_role()
returns text language sql stable security definer set search_path=public
as $$
  select role from public.admin_users
  where user_id=auth.uid() and active=true
  limit 1
$$;
revoke all on function public.current_admin_role() from public;
-- RLS policies call this function for visitors too, so both API roles need EXECUTE.
grant execute on function public.current_admin_role() to anon, authenticated, service_role;

-- Keep updated_at accurate on every product edit.
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path=public
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists products_touch_updated_at on public.products;
create trigger products_touch_updated_at before update on public.products
for each row execute function public.touch_updated_at();

-- Keep the WhatsApp number private. The public site receives it only while WhatsApp is enabled.
create table if not exists public.admin_private_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- One-time move of an old public whatsapp_number into the private table.
-- The public copy is removed only after the private table holds a number, so nothing is lost.
insert into public.admin_private_settings(key,value)
select key,value from public.app_settings where key='whatsapp_number'
on conflict (key) do nothing;
delete from public.app_settings
where key='whatsapp_number'
  and exists (select 1 from public.admin_private_settings where key='whatsapp_number');

create or replace function public.get_public_whatsapp()
returns text
language sql
stable
security definer
set search_path=public
as $$
  select case
    when (select value from public.app_settings where key='whatsapp_enabled') = 'true'::jsonb
    then (select value #>> '{}' from public.admin_private_settings where key='whatsapp_number')
    else null
  end
$$;
revoke all on function public.get_public_whatsapp() from public;
grant execute on function public.get_public_whatsapp() to anon, authenticated, service_role;

-- Row Level Security on every table.
alter table public.admin_users enable row level security;
alter table public.products enable row level security;
alter table public.app_settings enable row level security;
alter table public.admin_private_settings enable row level security;

-- Explicit API grants (RLS below still decides which rows each user can touch).
grant usage on schema public to anon, authenticated;
grant select on public.products, public.app_settings to anon;
grant select, insert, update, delete on public.products, public.app_settings, public.admin_private_settings, public.admin_users to authenticated;
revoke all on public.admin_private_settings, public.admin_users from anon;

-- app_settings
drop policy if exists "read app settings" on public.app_settings;
drop policy if exists "public read display settings" on public.app_settings;
create policy "public read display settings" on public.app_settings
for select using (key in ('prices_visible','whatsapp_enabled','logo_url','storefront_url'));

drop policy if exists "manage app settings" on public.app_settings;
create policy "manage app settings" on public.app_settings
for all to authenticated using (public.current_admin_role() in ('owner','manager'))
with check (public.current_admin_role() in ('owner','manager'));

-- admin_private_settings (owner / manager only)
drop policy if exists "read private admin settings" on public.admin_private_settings;
create policy "read private admin settings" on public.admin_private_settings
for select to authenticated using (public.current_admin_role() in ('owner','manager'));

drop policy if exists "manage private admin settings" on public.admin_private_settings;
create policy "manage private admin settings" on public.admin_private_settings
for all to authenticated using (public.current_admin_role() in ('owner','manager'))
with check (public.current_admin_role() in ('owner','manager'));

-- products: visitors see visible products; staff see all; editors add/edit/hide; owner/manager delete.
drop policy if exists "public read visible products" on public.products;
create policy "public read visible products" on public.products
for select using (visible=true or public.current_admin_role() in ('owner','manager','catalog_editor','viewer'));

drop policy if exists "edit products" on public.products;
create policy "edit products" on public.products
for insert to authenticated with check (public.current_admin_role() in ('owner','manager','catalog_editor'));

drop policy if exists "update products" on public.products;
create policy "update products" on public.products
for update to authenticated using (public.current_admin_role() in ('owner','manager','catalog_editor'))
with check (public.current_admin_role() in ('owner','manager','catalog_editor'));

drop policy if exists "delete products" on public.products;
create policy "delete products" on public.products
for delete to authenticated using (public.current_admin_role() in ('owner','manager'));

-- admin_users: each user reads their own row; only the owner manages staff.
drop policy if exists "read own admin role" on public.admin_users;
create policy "read own admin role" on public.admin_users
for select to authenticated using (user_id=auth.uid() or public.current_admin_role()='owner');

drop policy if exists "owner manages admin users" on public.admin_users;
create policy "owner manages admin users" on public.admin_users
for all to authenticated using (public.current_admin_role()='owner')
with check (public.current_admin_role()='owner');

-- Product image storage. Images are public; only authorized catalog staff can upload/change.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('product-images','product-images',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true, file_size_limit=5242880,
  allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "public view product images" on storage.objects;
create policy "public view product images" on storage.objects
for select using (bucket_id='product-images');

drop policy if exists "staff upload product images" on storage.objects;
create policy "staff upload product images" on storage.objects
for insert to authenticated with check (
  bucket_id='product-images'
  and public.current_admin_role() in ('owner','manager','catalog_editor')
);

drop policy if exists "staff update product images" on storage.objects;
create policy "staff update product images" on storage.objects
for update to authenticated using (
  bucket_id='product-images'
  and public.current_admin_role() in ('owner','manager','catalog_editor')
) with check (
  bucket_id='product-images'
  and public.current_admin_role() in ('owner','manager','catalog_editor')
);

-- Owner/manager may delete any image; editors may delete only images they uploaded
-- (used to clean up an upload when saving the product fails).
drop policy if exists "managers delete product images" on storage.objects;
create policy "managers delete product images" on storage.objects
for delete to authenticated using (
  bucket_id='product-images'
  and (
    public.current_admin_role() in ('owner','manager')
    or (public.current_admin_role()='catalog_editor' and owner_id = auth.uid()::text)
  )
);

-- BOOTSTRAP:
-- 1) Create the first owner in Supabase Authentication > Users.
-- 2) Copy that user's UUID and run:
-- insert into public.admin_users(user_id,role,active)
-- values ('PASTE_AUTH_USER_UUID_HERE','owner',true)
-- on conflict (user_id) do update set role='owner', active=true;
-- Create other staff users in Authentication, then insert their UUID with one role:
-- 'manager' | 'catalog_editor' | 'viewer'.

-- CHECK (read-only): confirm the owner row exists and is linked to the right email.
-- select u.email, a.role, a.active from public.admin_users a join auth.users u on u.id=a.user_id;
