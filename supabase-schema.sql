create extension if not exists pgcrypto;

-- AMINOS MARKET: independent catalog database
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

create or replace function public.current_admin_role()
returns text language sql stable security definer set search_path=public
as $
  select role from public.admin_users
  where user_id=auth.uid() and active=true
  limit 1
$;

-- Keep the WhatsApp number private. The public site receives it only while WhatsApp is enabled.
create table if not exists public.admin_private_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.admin_private_settings(key,value)
select key,value from public.app_settings where key='whatsapp_number'
on conflict (key) do nothing;
delete from public.app_settings where key='whatsapp_number';

alter table public.admin_private_settings enable row level security;

drop policy if exists "read app settings" on public.app_settings;
create policy "public read display settings" on public.app_settings
for select using (key in ('prices_visible','whatsapp_enabled'));

drop policy if exists "read private admin settings" on public.admin_private_settings;
create policy "read private admin settings" on public.admin_private_settings
for select using (public.current_admin_role() in ('owner','manager'));

drop policy if exists "manage private admin settings" on public.admin_private_settings;
create policy "manage private admin settings" on public.admin_private_settings
for all using (public.current_admin_role() in ('owner','manager'))
with check (public.current_admin_role() in ('owner','manager'));

create or replace function public.get_public_whatsapp()
returns text
language sql
stable
security definer
set search_path=public
as $
  select case
    when (select value from public.app_settings where key='whatsapp_enabled') = 'true'::jsonb
    then (select value #>> '{}' from public.admin_private_settings where key='whatsapp_number')
    else null
  end
$;
grant execute on function public.get_public_whatsapp() to anon, authenticated;

alter table public.admin_users enable row level security;
alter table public.products enable row level security;
alter table public.app_settings enable row level security;

drop policy if exists "public read visible products" on public.products;
create policy "public read visible products" on public.products
for select using (visible=true or public.current_admin_role() in ('owner','manager','catalog_editor','viewer'));

drop policy if exists "edit products" on public.products;
create policy "edit products" on public.products
for insert with check (public.current_admin_role() in ('owner','manager','catalog_editor'));

drop policy if exists "update products" on public.products;
create policy "update products" on public.products
for update using (public.current_admin_role() in ('owner','manager','catalog_editor'))
with check (public.current_admin_role() in ('owner','manager','catalog_editor'));

drop policy if exists "delete products" on public.products;
create policy "delete products" on public.products
for delete using (public.current_admin_role() in ('owner','manager'));

drop policy if exists "read app settings" on public.app_settings;
create policy "read app settings" on public.app_settings
for select using (true);

drop policy if exists "manage app settings" on public.app_settings;
create policy "manage app settings" on public.app_settings
for all using (public.current_admin_role() in ('owner','manager'))
with check (public.current_admin_role() in ('owner','manager'));

drop policy if exists "read own admin role" on public.admin_users;
create policy "read own admin role" on public.admin_users
for select using (user_id=auth.uid() or public.current_admin_role()='owner');

drop policy if exists "owner manages admin users" on public.admin_users;
create policy "owner manages admin users" on public.admin_users
for all using (public.current_admin_role()='owner')
with check (public.current_admin_role()='owner');

-- Product image storage. Images are public; only authorized catalog staff can upload/change/delete.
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

drop policy if exists "managers delete product images" on storage.objects;
create policy "managers delete product images" on storage.objects
for delete to authenticated using (
  bucket_id='product-images'
  and public.current_admin_role() in ('owner','manager')
);

-- BOOTSTRAP:
-- 1) Create the first owner in Supabase Authentication > Users.
-- 2) Copy that user's UUID and run:
-- insert into public.admin_users(user_id,role,active)
-- values ('PASTE_AUTH_USER_UUID_HERE','owner',true);
-- Create other staff users in Authentication, then insert their UUID with one role:
-- 'manager' | 'catalog_editor' | 'viewer'.
