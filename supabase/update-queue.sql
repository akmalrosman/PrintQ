-- Adds queue position and estimated ready time to an existing PrintQ database.
-- Run once in the Supabase SQL Editor.
-- New databases do not need this file (schema.sql already includes it).

alter table public.shop_settings
  add column if not exists minutes_per_order int not null default 10
  check (minutes_per_order between 1 and 240);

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

revoke execute on function public.track_order(text) from public;
grant  execute on function public.track_order(text) to anon, authenticated;
