-- Adds banner printing to an existing PrintQ database.
-- Run once in the Supabase SQL Editor, then run seed.sql.
-- New databases do not need this file (schema.sql already includes it).

create table if not exists public.banner_materials (
  id             bigint generated always as identity primary key,
  name           text not null unique,
  description    text,
  price_per_sqft numeric(8,2) not null check (price_per_sqft >= 0),
  is_active      boolean not null default true,
  sort_order     int not null default 0
);

alter table public.banner_materials enable row level security;
grant select on public.banner_materials to anon, authenticated;
grant insert, update, delete on public.banner_materials to authenticated;
drop policy if exists "Anyone can read active banner materials" on public.banner_materials;
drop policy if exists "Admins manage banner materials" on public.banner_materials;
create policy "Anyone can read active banner materials" on public.banner_materials
  for select using (is_active or public.is_admin());
create policy "Admins manage banner materials" on public.banner_materials
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.finishing_options add column if not exists product text not null default 'document';
alter table public.finishing_options drop constraint if exists finishing_options_product_check;
alter table public.finishing_options add constraint finishing_options_product_check
  check (product in ('document', 'banner'));
alter table public.finishing_options drop constraint if exists finishing_options_name_key;
alter table public.finishing_options drop constraint if exists finishing_options_product_name_key;
alter table public.finishing_options add constraint finishing_options_product_name_key unique (product, name);

alter table public.orders add column if not exists product text not null default 'document';
alter table public.orders drop constraint if exists orders_product_check;
alter table public.orders add constraint orders_product_check check (product in ('document', 'banner'));
alter table public.orders alter column page_count drop not null;
alter table public.orders alter column paper_price_id drop not null;
alter table public.orders alter column paper_type_id drop not null;
alter table public.orders alter column sides drop not null;
alter table public.orders add column if not exists banner_material_id bigint references public.banner_materials(id);
alter table public.orders add column if not exists width_ft numeric(5,1) check (width_ft between 1 and 50);
alter table public.orders add column if not exists height_ft numeric(5,1) check (height_ft between 1 and 50);
alter table public.orders drop constraint if exists orders_product_fields_check;
alter table public.orders add constraint orders_product_fields_check check (
  (product = 'document' and page_count is not null and paper_price_id is not null
     and paper_type_id is not null and sides is not null)
  or
  (product = 'banner' and banner_material_id is not null
     and width_ft is not null and height_ft is not null)
);

update storage.buckets set file_size_limit = 52428800 where id = 'print-files';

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
