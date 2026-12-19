-- =====================================================================
-- Curvana & Co — seed data (run AFTER 01_schema.sql)
--
-- Copies the current shop into the database:
--   * the 6 products in data/products/*.json (all published, as on the live site)
--   * the settings in data/site.json
-- Generated from those files, so the values match them exactly. (The files
-- were removed in step 4; this seed keeps a copy of their data.)
--
-- Safe to run again: rows that already exist are left alone
-- ("on conflict ... do nothing"), so edits made in the admin dashboard are
-- never overwritten.
--
-- Photo paths are still the website paths (e.g. /images/wrap-midi-front.jpg
-- and /images/stock/hero-main.jpg). They will be moved into the
-- "product-photos" storage bucket in a later step.
-- Prices are empty in the files, so they are NULL here ("Price on request").
-- =====================================================================

insert into public.products (
  slug, name, category, colour, price,
  sizes, description, fabric, care,
  model_height, model_size,
  measurements,
  is_new, position,
  photos,
  published
)
values
  -- The Everyday Top (data/products/everyday-top.json)
  ('everyday-top', 'The Everyday Top', 'Tops', 'Ivory', null,
   array['L', 'XL', '2XL', '3XL', '4XL']::text[], '', '', '',
   '', '',
   '[{"name":"Bust","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Shoulder","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Length","L":"","XL":"","2XL":"","3XL":"","4XL":""}]'::jsonb,
   false, 4,
   '[{"src":"/images/everyday-top-front.jpg","alt":"The Everyday Top in ivory, front view"},{"src":"/images/everyday-top-back.jpg","alt":"The Everyday Top in ivory, back view"},{"src":"/images/everyday-top-detail.jpg","alt":"Close-up of the fabric on The Everyday Top in ivory"}]'::jsonb,
   true),
  -- The Linen Co-ord (data/products/linen-co-ord.json)
  ('linen-co-ord', 'The Linen Co-ord', 'Co-ords', 'Chocolate', null,
   array['L', 'XL', '2XL', '3XL', '4XL']::text[], '', '', '',
   '', '',
   '[{"name":"Top bust","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Top length","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Bottom waist","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Bottom length","L":"","XL":"","2XL":"","3XL":"","4XL":""}]'::jsonb,
   true, 5,
   '[{"src":"/images/linen-co-ord-front.jpg","alt":"The Linen Co-ord set in chocolate, front view"},{"src":"/images/linen-co-ord-back.jpg","alt":"The Linen Co-ord set in chocolate, back view"},{"src":"/images/linen-co-ord-detail.jpg","alt":"Close-up of the linen texture on The Linen Co-ord in chocolate"}]'::jsonb,
   true),
  -- The Shirt Dress (data/products/shirt-dress.json)
  ('shirt-dress', 'The Shirt Dress', 'Dresses', 'Ivory stripe', null,
   array['L', 'XL', '2XL', '3XL', '4XL']::text[], '', '', '',
   '', '',
   '[{"name":"Bust","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Waist","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Hip","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Length","L":"","XL":"","2XL":"","3XL":"","4XL":""}]'::jsonb,
   true, 1,
   '[{"src":"/images/shirt-dress-front.jpg","alt":"The Shirt Dress in ivory stripe, front view"},{"src":"/images/shirt-dress-back.jpg","alt":"The Shirt Dress in ivory stripe, back view"},{"src":"/images/shirt-dress-detail.jpg","alt":"Close-up of the ivory stripe fabric on The Shirt Dress"}]'::jsonb,
   true),
  -- The Statement Dress (data/products/statement-dress.json)
  ('statement-dress', 'The Statement Dress', 'Dresses', 'Black', null,
   array['L', 'XL', '2XL', '3XL', '4XL']::text[], '', '', '',
   '', '',
   '[{"name":"Bust","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Waist","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Hip","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Length","L":"","XL":"","2XL":"","3XL":"","4XL":""}]'::jsonb,
   true, 2,
   '[{"src":"/images/statement-dress-front.jpg","alt":"The Statement Dress in black, front view"},{"src":"/images/statement-dress-back.jpg","alt":"The Statement Dress in black, back view"},{"src":"/images/statement-dress-detail.jpg","alt":"Close-up of the fabric on The Statement Dress in black"}]'::jsonb,
   true),
  -- The Tailored Shirt (data/products/tailored-shirt.json)
  ('tailored-shirt', 'The Tailored Shirt', 'Shirts', 'Olive', null,
   array['L', 'XL', '2XL', '3XL', '4XL']::text[], '', '', '',
   '', '',
   '[{"name":"Chest","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Shoulder","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Sleeve","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Length","L":"","XL":"","2XL":"","3XL":"","4XL":""}]'::jsonb,
   false, 3,
   '[{"src":"/images/tailored-shirt-front.jpg","alt":"The Tailored Shirt in olive, front view"},{"src":"/images/tailored-shirt-back.jpg","alt":"The Tailored Shirt in olive, back view"},{"src":"/images/tailored-shirt-detail.jpg","alt":"Close-up of the collar and buttons on The Tailored Shirt in olive"}]'::jsonb,
   true),
  -- The Wrap Midi (data/products/wrap-midi.json)
  ('wrap-midi', 'The Wrap Midi', 'Dresses', 'Olive', null,
   array['L', 'XL', '2XL', '3XL', '4XL']::text[], '', '', '',
   '', '',
   '[{"name":"Bust","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Waist","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Hip","L":"","XL":"","2XL":"","3XL":"","4XL":""},{"name":"Length","L":"","XL":"","2XL":"","3XL":"","4XL":""}]'::jsonb,
   false, 6,
   '[{"src":"/images/wrap-midi-front.jpg","alt":"The Wrap Midi dress in olive, front view"},{"src":"/images/wrap-midi-back.jpg","alt":"The Wrap Midi dress in olive, back view"},{"src":"/images/wrap-midi-detail.jpg","alt":"Close-up of the wrap tie on The Wrap Midi in olive"}]'::jsonb,
   true)
on conflict (slug) do nothing;

insert into public.site_settings (
  id, whatsapp, email, instagram,
  delivery_charge, delivery_time, exchange_policy,
  story_heading, story_text, story_vision,
  hero_image, plus_image, plus_detail_image, delivery_image,
  story_image, story_detail_image,
  instagram_photos, size_guide
)
values (
  true, '070 369 9555', 'curvana.co@gmail.com', 'curvana.co',
  '', '', '',
  'Designed for every curve.',
  'Clothing should celebrate your presence, not hide your shape. Curvana & Co creates elegant, smart-casual pieces in sizes L to 4XL — designed to fit beautifully and help you feel confident, every day.',
  '',
  -- home page photos ("stock": true = Pexels stock photo, replace with your own)
  '{"src":"/images/stock/hero-main.jpg","alt":"Woman in a deep wine velvet dress against a warm beige wall","stock":true}'::jsonb,
  '{"src":"","alt":"","stock":false}'::jsonb,
  '{"src":"","alt":"","stock":false}'::jsonb,
  '{"src":"/images/stock/delivery.jpg","alt":"An open delivery box with a folded top wrapped in tissue paper","stock":true}'::jsonb,
  '{"src":"/images/stock/story-main.jpg","alt":"A stack of folded clothes in warm earthy tones beside dried pampas grass","stock":true}'::jsonb,
  '{"src":"/images/stock/story-detail.jpg","alt":"Hands wrapping a garment in brown paper","stock":true}'::jsonb,
  '[{"src":"/images/stock/insta-01.jpg","alt":"Woman in a backless wine velvet dress","stock":true},{"src":"/images/stock/insta-02.jpg","alt":"Neutral-toned clothes hanging on rails in a bright studio","stock":true},{"src":"/images/stock/insta-03.jpg","alt":"Woman in a soft blush jacket against a terracotta wall","stock":true},{"src":"/images/stock/insta-04.jpg","alt":"Plus-size woman in a cobalt blue dress sitting on a stool","stock":true},{"src":"/images/stock/insta-05.jpg","alt":"A clothes rail with shirts in rust, blush and grey","stock":true},{"src":"/images/stock/insta-06.jpg","alt":"Two women in minimal knitwear and cream tones","stock":true}]'::jsonb,
  -- size guide: body measurements in inches (still empty in data/site.json)
  '[{"size":"L","bust":"","waist":"","hip":""},{"size":"XL","bust":"","waist":"","hip":""},{"size":"2XL","bust":"","waist":"","hip":""},{"size":"3XL","bust":"","waist":"","hip":""},{"size":"4XL","bust":"","waist":"","hip":""}]'::jsonb
)
on conflict (id) do nothing;

-- Check: should show 6 products and 1 settings row
select (select count(*) from public.products) as products,
       (select count(*) from public.site_settings) as settings_rows;
