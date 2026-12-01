-- PrintQ sample data (placeholder shop details and prices).
-- Safe to run more than once: existing rows are updated, not duplicated.

insert into public.shop_settings
  (id, shop_name, tagline, about, address, phone, whatsapp, email, opening_hours, minutes_per_order)
values (
  1,
  'PrintQ Demo Print Shop',
  'Fast, affordable printing in Parit Raja',
  'Order online, then pick up your printing at our shop.',
  'Parit Raja, 86400 Batu Pahat, Johor',
  '012-345 6789',
  '60123456789',
  'hello@example.com',
  E'Mon–Fri: 8:00 AM – 10:00 PM\nSat–Sun: 9:00 AM – 6:00 PM',
  10
)
on conflict (id) do update set
  shop_name = excluded.shop_name, tagline = excluded.tagline, about = excluded.about,
  address = excluded.address, phone = excluded.phone, whatsapp = excluded.whatsapp,
  email = excluded.email, opening_hours = excluded.opening_hours,
  minutes_per_order = excluded.minutes_per_order, updated_at = now();

merge into public.services s
using (
  select * from (values
    ('Document Printing',    'Notes, assignments and reports in B&W or colour.', 1),
    ('Poster & A3 Printing', 'Posters, charts and large prints.',                2),
    ('Binding',              'Tape or comb binding for reports and theses.',     3),
    ('Banner Printing',      'Vinyl and canvas banners in any size.',            4),
    ('Photocopy & Scanning', 'Walk-in service at the counter.',                  5)
  ) as t(name, description, sort_order)
) as v
on s.name = v.name
when matched then update set description = v.description, sort_order = v.sort_order
when not matched then insert (name, description, sort_order) values (v.name, v.description, v.sort_order);

insert into public.paper_prices (paper_size, colour_mode, price_per_page, sort_order) values
  ('A4', 'bw',     0.10, 1),
  ('A4', 'colour', 0.50, 2),
  ('A3', 'bw',     0.30, 3),
  ('A3', 'colour', 1.50, 4)
on conflict (paper_size, colour_mode) do update set
  price_per_page = excluded.price_per_page, sort_order = excluded.sort_order;

insert into public.paper_types (name, description, extra_per_page, sort_order) values
  ('Standard 80gsm',  'Normal printer paper. Best for notes and assignments.',        0.00, 1),
  ('Premium 100gsm',  'Thicker and smoother than normal paper. Best for reports and resumes.', 0.10, 2),
  ('Glossy photo',    'Shiny photo paper with bright colours. Best for photos and posters.',  1.00, 3),
  ('Art card 260gsm', 'Stiff, thick card. Best for covers, certificates and cards.',  0.80, 4)
on conflict (name) do update set
  description = excluded.description, extra_per_page = excluded.extra_per_page, sort_order = excluded.sort_order;

insert into public.banner_materials (name, description, price_per_sqft, sort_order) values
  ('Vinyl',        'Strong and waterproof. Best for outdoor banners and events.',   1.50, 1),
  ('Glossy vinyl', 'Shiny finish with bright colours. Best for indoor displays.',   2.00, 2),
  ('Canvas',       'Matte fabric look. Best for exhibitions and decoration.',       3.50, 3)
on conflict (name) do update set
  description = excluded.description, price_per_sqft = excluded.price_per_sqft, sort_order = excluded.sort_order;

insert into public.finishing_options (product, name, description, price_per_copy, sort_order) values
  ('document', 'None',          'Loose pages with no binding.',                                        0.00, 1),
  ('document', 'Staple',        'One staple in the top-left corner. Best for short documents.',        0.20, 2),
  ('document', 'Tape binding',  'Spine sealed with tape and a clear front cover. Best for reports.',   2.00, 3),
  ('document', 'Comb binding',  'Plastic comb spine, pages open flat. Best for theses and manuals.',   3.50, 4),
  ('banner',   'None',          'Plain banner with no fittings.',                                      0.00, 1),
  ('banner',   'Eyelets',       'Metal rings around the edges for tying or hanging with rope.',        5.00, 2),
  ('banner',   'Wooden rods',   'Wooden rods at the top and bottom so the banner hangs flat.',        12.00, 3)
on conflict (product, name) do update set
  description = excluded.description, price_per_copy = excluded.price_per_copy, sort_order = excluded.sort_order;
