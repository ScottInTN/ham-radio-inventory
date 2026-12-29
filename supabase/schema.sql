-- Ham Radio Inventory: initial database schema
-- Run this in Supabase SQL Editor after creating the project.
-- This starter schema is designed for one primary owner, with authenticated access.

create extension if not exists pgcrypto;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  icon text,
  color text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties(id) on delete cascade,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.storage_locations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.rooms(id) on delete cascade,
  parent_location_id uuid references public.storage_locations(id) on delete set null,
  name text not null,
  location_type text not null default 'area',
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.containers (
  id uuid primary key default gen_random_uuid(),
  storage_location_id uuid references public.storage_locations(id) on delete set null,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  manufacturer text,
  model text,
  serial_number text,
  description text,
  condition text,
  quantity integer not null default 1 check (quantity > 0),
  specifications jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.item_photos (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  storage_path text not null,
  caption text,
  is_primary boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.item_locations (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  storage_location_id uuid references public.storage_locations(id) on delete set null,
  container_id uuid references public.containers(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  check (storage_location_id is not null or container_id is not null)
);

create table if not exists public.location_photos (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.rooms(id) on delete cascade,
  storage_location_id uuid references public.storage_locations(id) on delete cascade,
  storage_path text not null,
  caption text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  check (room_id is not null or storage_location_id is not null)
);

create table if not exists public.photo_hotspots (
  id uuid primary key default gen_random_uuid(),
  location_photo_id uuid not null references public.location_photos(id) on delete cascade,
  storage_location_id uuid not null references public.storage_locations(id) on delete cascade,
  label text,
  -- Coordinates are normalized from 0 to 1 relative to the original image.
  x numeric not null check (x >= 0 and x <= 1),
  y numeric not null check (y >= 0 and y <= 1),
  width numeric not null check (width > 0 and width <= 1),
  height numeric not null check (height > 0 and height <= 1),
  created_at timestamptz not null default now()
);

create index if not exists items_category_id_idx on public.items(category_id);
create index if not exists item_photos_item_id_idx on public.item_photos(item_id);
create index if not exists item_locations_item_id_idx on public.item_locations(item_id);
create index if not exists storage_locations_room_id_idx on public.storage_locations(room_id);
create index if not exists photo_hotspots_photo_id_idx on public.photo_hotspots(location_photo_id);

-- Enable row-level security. The initial single-owner policy allows authenticated
-- users to work with the collection. We can tighten this to Dad's account once
-- his login is established.
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'categories','properties','rooms','storage_locations','containers',
    'items','item_photos','item_locations','location_photos','photo_hotspots'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format(
      'create policy "Authenticated users can manage %I" on public.%I for all to authenticated using (true) with check (true)',
      tbl, tbl
    );
  end loop;
end $$;

insert into public.categories (name, icon, color, sort_order)
values
  ('Ham Radios', 'radio-tower', 'blue', 1),
  ('CB Radios', 'radio-tower', 'violet', 2),
  ('Accessories', 'wrench', 'orange', 3),
  ('3D Printing', 'boxes', 'green', 4),
  ('Electronics', 'cpu', 'teal', 5),
  ('Test Equipment', 'sliders-horizontal', 'amber', 6),
  ('Tools', 'wrench', 'rose', 7),
  ('Other', 'archive', 'gray', 8)
on conflict (name) do nothing;

-- Create a private bucket for item and storage photos.
insert into storage.buckets (id, name, public)
values ('inventory-photos', 'inventory-photos', false)
on conflict (id) do nothing;

create policy "Authenticated users can view inventory photos"
on storage.objects for select to authenticated
using (bucket_id = 'inventory-photos');

create policy "Authenticated users can upload inventory photos"
on storage.objects for insert to authenticated
with check (bucket_id = 'inventory-photos');

create policy "Authenticated users can update inventory photos"
on storage.objects for update to authenticated
using (bucket_id = 'inventory-photos')
with check (bucket_id = 'inventory-photos');

create policy "Authenticated users can delete inventory photos"
on storage.objects for delete to authenticated
using (bucket_id = 'inventory-photos');
