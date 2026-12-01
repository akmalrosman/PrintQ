-- PrintQ database schema
-- Run this first in the Supabase SQL Editor, then run seed.sql.

-- Tables

create table public.shop_settings (
  id            smallint primary key default 1 check (id = 1),
  shop_name     text not null,
  tagline       text,
  about         text,
  address       text,
  phone         text,
  whatsapp      text,
  email         text,
  opening_hours text,
  minutes_per_order int not null default 10 check (minutes_per_order between 1 and 240),
  updated_at    timestamptz not null default now()
);

create table public.services (
  id          bigint generated always as identity primary key,
  name        text not null,
  description text,
  is_active   boolean not null default true,
  sort_order  int not null default 0
);

create table public.paper_prices (
  id             bigint generated always as identity primary key,
  paper_size     text not null,
  colour_mode    text not null check (colour_mode in ('bw', 'colour')),
  price_per_page numeric(8,2) not null check (price_per_page >= 0),
  is_active      boolean not null default true,
  sort_order     int not null default 0,
  unique (paper_size, colour_mode)
);

create table public.paper_types (
  id             bigint generated always as identity primary key,
  name           text not null unique,
  description    text,
  extra_per_page numeric(8,2) not null default 0 check (extra_per_page >= 0),
  is_active      boolean not null default true,
  sort_order     int not null default 0
);

create table public.banner_materials (
  id             bigint generated always as identity primary key,
  name           text not null unique,
  description    text,
  price_per_sqft numeric(8,2) not null check (price_per_sqft >= 0),
  is_active      boolean not null default true,
  sort_order     int not null default 0
);

create table public.finishing_options (
  id             bigint generated always as identity primary key,
  product        text not null default 'document' check (product in ('document', 'banner')),
  name           text not null,
  description    text,
  price_per_copy numeric(8,2) not null default 0 check (price_per_copy >= 0),
  is_active      boolean not null default true,
  sort_order     int not null default 0,
  unique (product, name)
);

create table public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  full_name  text,
  created_at timestamptz not null default now()
);

create type public.order_status as enum
  ('received', 'printing', 'ready', 'collected', 'cancelled');

create table public.orders (
  id                 uuid primary key default gen_random_uuid(),
  tracking_code      text not null unique,
  product            text not null default 'document' check (product in ('document', 'banner')),
  customer_name      text not null check (char_length(customer_name) between 2 and 80),
  phone              text not null,
  email              text,
  file_path          text not null,
  file_name          text not null,
  copies             int  not null check (copies between 1 and 500),
  page_count         int  check (page_count between 1 and 2000),
  paper_price_id     bigint references public.paper_prices(id),
  paper_type_id      bigint references public.paper_types(id),
  sides              text check (sides in ('single', 'double')),
  banner_material_id bigint references public.banner_materials(id),
  width_ft           numeric(5,1) check (width_ft between 1 and 50),
  height_ft          numeric(5,1) check (height_ft between 1 and 50),
  finishing_id       bigint references public.finishing_options(id),
  notes              text check (char_length(notes) <= 500),
  total_price        numeric(10,2) not null,
  status             public.order_status not null default 'received',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint orders_product_fields_check check (
    (product = 'document' and page_count is not null and paper_price_id is not null
       and paper_type_id is not null and sides is not null)
    or
    (product = 'banner' and banner_material_id is not null
       and width_ft is not null and height_ft is not null)
  )
);

create index orders_status_idx     on public.orders (status);
create index orders_created_at_idx on public.orders (created_at desc);

create table public.order_status_history (
  id         bigint generated always as identity primary key,
  order_id   uuid not null references public.orders(id) on delete cascade,
  status     public.order_status not null,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users(id)
);

create index order_status_history_order_idx on public.order_status_history (order_id);

-- Helper functions and triggers

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.generate_tracking_code()
returns text
language plpgsql security definer set search_path = public
as $$
declare
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := 'PQ-';
    for i in 1..6 loop
      code := code || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.orders o where o.tracking_code = code);
  end loop;
  return code;
end;
$$;

create or replace function public.check_order_basics(
  p_customer_name text,
  p_phone         text,
  p_file_path     text,
  p_copies        int
)
returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  if char_length(trim(coalesce(p_customer_name, ''))) < 2 then
    raise exception 'Please enter your name.';
  end if;
  if coalesce(p_phone, '') !~ '^[0-9+ -]{9,15}$' then
    raise exception 'Please enter a valid phone number.';
  end if;
  if p_copies is null or p_copies < 1 or p_copies > 500 then
    raise exception 'Quantity must be between 1 and 500.';
  end if;
  if p_file_path is null
     or p_file_path not like 'orders/%'
     or not exists (select 1 from storage.objects
                    where bucket_id = 'print-files' and name = p_file_path) then
    raise exception 'The uploaded file could not be found. Please upload it again.';
  end if;
end;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger orders_touch_updated_at
  before update on public.orders
  for each row execute function public.touch_updated_at();

create or replace function public.log_order_status()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_status_history (order_id, status, changed_by)
    values (new.id, new.status, auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.order_status_history (order_id, status, changed_by)
    values (new.id, new.status, auth.uid());
  end if;
  return new;
end;
$$;

create trigger orders_log_status
  after insert or update of status on public.orders
  for each row execute function public.log_order_status();

-- Order functions used by the website

create or replace function public.submit_order(
  p_customer_name  text,
  p_phone          text,
  p_email          text,
  p_file_path      text,
  p_file_name      text,
  p_page_count     int,
  p_copies         int,
  p_paper_price_id bigint,
  p_paper_type_id  bigint,
  p_sides          text,
  p_finishing_id   bigint,
  p_notes          text
)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_page_price   numeric;
  v_extra_price  numeric;
  v_finish_price numeric := 0;
  v_total        numeric;
  v_code         text;
begin
  perform public.check_order_basics(p_customer_name, p_phone, p_file_path, p_copies);

  if p_page_count is null or p_page_count < 1 or p_page_count > 2000 then
    raise exception 'Number of pages must be between 1 and 2000.';
  end if;
  if p_sides not in ('single', 'double') then
    raise exception 'Please choose single- or double-sided printing.';
  end if;

  select price_per_page into v_page_price
  from public.paper_prices
  where id = p_paper_price_id and is_active;
  if v_page_price is null then
    raise exception 'Please choose a valid paper size and colour.';
  end if;

  select extra_per_page into v_extra_price
  from public.paper_types
  where id = p_paper_type_id and is_active;
  if v_extra_price is null then
    raise exception 'Please choose a valid paper type.';
  end if;

  if p_finishing_id is not null then
    select price_per_copy into v_finish_price
    from public.finishing_options
    where id = p_finishing_id and product = 'document' and is_active;
    if v_finish_price is null then
      raise exception 'Please choose a valid finishing option.';
    end if;
  end if;

  v_total := round((v_page_price + v_extra_price) * p_page_count * p_copies
                   + v_finish_price * p_copies, 2);
  v_code  := public.generate_tracking_code();

  insert into public.orders (
    tracking_code, product, customer_name, phone, email, file_path, file_name,
    page_count, copies, paper_price_id, paper_type_id, sides, finishing_id, notes, total_price
  ) values (
    v_code, 'document', trim(p_customer_name), trim(p_phone), nullif(trim(p_email), ''),
    p_file_path, p_file_name, p_page_count, p_copies, p_paper_price_id,
    p_paper_type_id, p_sides, p_finishing_id, nullif(trim(p_notes), ''), v_total
  );

  return json_build_object('tracking_code', v_code, 'total_price', v_total);
end;
$$;

create or replace function public.submit_banner_order(
  p_customer_name text,
  p_phone         text,
  p_file_path     text,
  p_file_name     text,
  p_width_ft      numeric,
  p_height_ft     numeric,
  p_copies        int,
  p_material_id   bigint,
  p_finishing_id  bigint,
  p_notes         text
)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_sqft_price   numeric;
  v_finish_price numeric := 0;
  v_total        numeric;
  v_code         text;
begin
  perform public.check_order_basics(p_customer_name, p_phone, p_file_path, p_copies);

  if p_width_ft is null or p_width_ft < 1 or p_width_ft > 50
     or p_height_ft is null or p_height_ft < 1 or p_height_ft > 50 then
    raise exception 'Banner width and height must be between 1 and 50 feet.';
  end if;

  select price_per_sqft into v_sqft_price
  from public.banner_materials
  where id = p_material_id and is_active;
  if v_sqft_price is null then
    raise exception 'Please choose a valid banner material.';
  end if;

  if p_finishing_id is not null then
    select price_per_copy into v_finish_price
    from public.finishing_options
    where id = p_finishing_id and product = 'banner' and is_active;
    if v_finish_price is null then
      raise exception 'Please choose a valid banner finishing.';
    end if;
  end if;

  v_total := round(round(p_width_ft, 1) * round(p_height_ft, 1) * v_sqft_price * p_copies
                   + v_finish_price * p_copies, 2);
  v_code  := public.generate_tracking_code();

  insert into public.orders (
    tracking_code, product, customer_name, phone, file_path, file_name, copies,
    width_ft, height_ft, banner_material_id, finishing_id, notes, total_price
  ) values (
    v_code, 'banner', trim(p_customer_name), trim(p_phone), p_file_path, p_file_name, p_copies,
    round(p_width_ft, 1), round(p_height_ft, 1), p_material_id, p_finishing_id,
    nullif(trim(p_notes), ''), v_total
  );

  return json_build_object('tracking_code', v_code, 'total_price', v_total);
end;
$$;

create or replace function public.track_order(p_code text)
returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'tracking_code', o.tracking_code,
    'product',       o.product,
    'status',        o.status,
    'created_at',    o.created_at,
    'updated_at',    o.updated_at,
    'total_price',   o.total_price,
    'file_name',     o.file_name,
    'copies',        o.copies,
    'page_count',    o.page_count,
    'paper_size',    p.paper_size,
    'colour_mode',   p.colour_mode,
    'paper_type',    t.name,
    'sides',         o.sides,
    'width_ft',      o.width_ft,
    'height_ft',     o.height_ft,
    'material',      m.name,
    'finishing',     f.name,
    'queue_position', case when o.status in ('received', 'printing') then (
      select count(*) from public.orders q
      where q.status in ('received', 'printing') and q.created_at <= o.created_at
    ) end,
    'minutes_per_order', (select s.minutes_per_order from public.shop_settings s where s.id = 1),
    'history', (
      select json_agg(json_build_object('status', h.status, 'changed_at', h.changed_at)
                      order by h.changed_at)
      from public.order_status_history h
      where h.order_id = o.id
    )
  )
  from public.orders o
  left join public.paper_prices p on p.id = o.paper_price_id
  left join public.paper_types t on t.id = o.paper_type_id
  left join public.banner_materials m on m.id = o.banner_material_id
  left join public.finishing_options f on f.id = o.finishing_id
  where o.tracking_code = upper(trim(p_code));
$$;

revoke execute on function public.generate_tracking_code() from public, anon, authenticated;
revoke execute on function public.check_order_basics(text, text, text, int) from public, anon, authenticated;
revoke execute on function public.submit_order(text, text, text, text, text, int, int, bigint, bigint, text, bigint, text) from public;
revoke execute on function public.submit_banner_order(text, text, text, text, numeric, numeric, int, bigint, bigint, text) from public;
revoke execute on function public.track_order(text) from public;
grant  execute on function public.submit_order(text, text, text, text, text, int, int, bigint, bigint, text, bigint, text) to anon, authenticated;
grant  execute on function public.submit_banner_order(text, text, text, text, numeric, numeric, int, bigint, bigint, text) to anon, authenticated;
grant  execute on function public.track_order(text) to anon, authenticated;

-- Table access

grant usage on schema public to anon, authenticated;

grant select on public.shop_settings, public.services, public.paper_prices, public.paper_types,
  public.banner_materials, public.finishing_options
  to anon, authenticated;
grant insert, update, delete on public.shop_settings, public.services, public.paper_prices, public.paper_types,
  public.banner_materials, public.finishing_options
  to authenticated;
grant select on public.admins to authenticated;
grant select, update, delete on public.orders to authenticated;
grant select on public.order_status_history to authenticated;

-- Row level security

alter table public.shop_settings        enable row level security;
alter table public.services             enable row level security;
alter table public.paper_prices         enable row level security;
alter table public.paper_types          enable row level security;
alter table public.banner_materials     enable row level security;
alter table public.finishing_options    enable row level security;
alter table public.admins               enable row level security;
alter table public.orders               enable row level security;
alter table public.order_status_history enable row level security;

create policy "Anyone can read shop settings" on public.shop_settings
  for select using (true);
create policy "Admins manage shop settings" on public.shop_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Anyone can read active services" on public.services
  for select using (is_active or public.is_admin());
create policy "Admins manage services" on public.services
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Anyone can read active paper prices" on public.paper_prices
  for select using (is_active or public.is_admin());
create policy "Admins manage paper prices" on public.paper_prices
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Anyone can read active paper types" on public.paper_types
  for select using (is_active or public.is_admin());
create policy "Admins manage paper types" on public.paper_types
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Anyone can read active banner materials" on public.banner_materials
  for select using (is_active or public.is_admin());
create policy "Admins manage banner materials" on public.banner_materials
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Anyone can read active finishing options" on public.finishing_options
  for select using (is_active or public.is_admin());
create policy "Admins manage finishing options" on public.finishing_options
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Users can read their own admin row" on public.admins
  for select to authenticated using (user_id = auth.uid());

create policy "Admins read orders" on public.orders
  for select to authenticated using (public.is_admin());
create policy "Admins update orders" on public.orders
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "Admins delete orders" on public.orders
  for delete to authenticated using (public.is_admin());

create policy "Admins read status history" on public.order_status_history
  for select to authenticated using (public.is_admin());

-- File storage

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'print-files', 'print-files', false, 52428800,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do nothing;

create policy "Anyone can upload print files" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'print-files' and (storage.foldername(name))[1] = 'orders');

create policy "Admins can read print files" on storage.objects
  for select to authenticated
  using (bucket_id = 'print-files' and public.is_admin());

create policy "Admins can delete print files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'print-files' and public.is_admin());

-- Realtime

alter publication supabase_realtime add table public.orders;
