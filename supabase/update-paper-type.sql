-- Adds paper type to an existing PrintQ database.
-- Run once in the Supabase SQL Editor, then run seed.sql.
-- New databases do not need this file (schema.sql already includes it).

create table if not exists public.paper_types (
  id             bigint generated always as identity primary key,
  name           text not null unique,
  description    text,
  extra_per_page numeric(8,2) not null default 0 check (extra_per_page >= 0),
  is_active      boolean not null default true,
  sort_order     int not null default 0
);

alter table public.paper_types enable row level security;

grant select on public.paper_types to anon, authenticated;
grant insert, update, delete on public.paper_types to authenticated;

drop policy if exists "Anyone can read active paper types" on public.paper_types;
drop policy if exists "Admins manage paper types" on public.paper_types;
create policy "Anyone can read active paper types" on public.paper_types
  for select using (is_active or public.is_admin());
create policy "Admins manage paper types" on public.paper_types
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.paper_types (name, description, extra_per_page, sort_order) values
  ('Standard 80gsm', 'Everyday printing paper', 0.00, 1)
on conflict (name) do nothing;

alter table public.orders add column if not exists paper_type_id bigint references public.paper_types(id);
update public.orders
set paper_type_id = (select id from public.paper_types where name = 'Standard 80gsm')
where paper_type_id is null;
alter table public.orders alter column paper_type_id set not null;

drop function if exists public.submit_order(text, text, text, text, text, int, int, bigint, text, bigint, text);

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
  if char_length(trim(coalesce(p_customer_name, ''))) < 2 then
    raise exception 'Please enter your name.';
  end if;
  if coalesce(p_phone, '') !~ '^[0-9+ -]{9,15}$' then
    raise exception 'Please enter a valid phone number.';
  end if;
  if p_email is not null and p_email <> '' and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Please enter a valid email address.';
  end if;
  if p_page_count is null or p_page_count < 1 or p_page_count > 2000 then
    raise exception 'Number of pages must be between 1 and 2000.';
  end if;
  if p_copies is null or p_copies < 1 or p_copies > 500 then
    raise exception 'Number of copies must be between 1 and 500.';
  end if;
  if p_sides not in ('single', 'double') then
    raise exception 'Please choose single- or double-sided printing.';
  end if;
  if p_file_path is null
     or p_file_path not like 'orders/%'
     or not exists (select 1 from storage.objects
                    where bucket_id = 'print-files' and name = p_file_path) then
    raise exception 'The uploaded file could not be found. Please upload it again.';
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
    where id = p_finishing_id and is_active;
    if v_finish_price is null then
      raise exception 'Please choose a valid finishing option.';
    end if;
  end if;

  v_total := round((v_page_price + v_extra_price) * p_page_count * p_copies
                   + v_finish_price * p_copies, 2);
  v_code  := public.generate_tracking_code();

  insert into public.orders (
    tracking_code, customer_name, phone, email, file_path, file_name,
    page_count, copies, paper_price_id, paper_type_id, sides, finishing_id, notes, total_price
  ) values (
    v_code, trim(p_customer_name), trim(p_phone), nullif(trim(p_email), ''),
    p_file_path, p_file_name, p_page_count, p_copies, p_paper_price_id,
    p_paper_type_id, p_sides, p_finishing_id, nullif(trim(p_notes), ''), v_total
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
    'status',        o.status,
    'created_at',    o.created_at,
    'updated_at',    o.updated_at,
    'total_price',   o.total_price,
    'file_name',     o.file_name,
    'page_count',    o.page_count,
    'copies',        o.copies,
    'paper_size',    p.paper_size,
    'colour_mode',   p.colour_mode,
    'paper_type',    t.name,
    'sides',         o.sides,
    'finishing',     f.name,
    'history', (
      select json_agg(json_build_object('status', h.status, 'changed_at', h.changed_at)
                      order by h.changed_at)
      from public.order_status_history h
      where h.order_id = o.id
    )
  )
  from public.orders o
  join public.paper_prices p on p.id = o.paper_price_id
  join public.paper_types t on t.id = o.paper_type_id
  left join public.finishing_options f on f.id = o.finishing_id
  where o.tracking_code = upper(trim(p_code));
$$;

revoke execute on function public.submit_order(text, text, text, text, text, int, int, bigint, bigint, text, bigint, text) from public;
revoke execute on function public.track_order(text) from public;
grant  execute on function public.submit_order(text, text, text, text, text, int, int, bigint, bigint, text, bigint, text) to anon, authenticated;
grant  execute on function public.track_order(text) to anon, authenticated;
