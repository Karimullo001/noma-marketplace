-- Ensure a fresh marketplace has categories for buyer filtering and seller listings.
INSERT INTO public.categories (name, slug, display_order)
VALUES
  ('Erkaklar', 'erkaklar', 10),
  ('Ayollar', 'ayollar', 20),
  ('Bolalar', 'bolalar', 30),
  ('Sport', 'sport', 40),
  ('Aksessuarlar', 'aksessuarlar', 50)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.categories (name, slug, parent_id, display_order)
SELECT category.name, category.slug, parent.id, category.display_order
FROM (VALUES
  ('erkaklar', 'Futbolkalar', 'erkaklar-futbolkalar', 101),
  ('erkaklar', 'Ko‘ylaklar', 'erkaklar-koylaklar', 102),
  ('erkaklar', 'Shimlar', 'erkaklar-shimlar', 103),
  ('erkaklar', 'Jinsilar', 'erkaklar-jinsilar', 104),
  ('erkaklar', 'Kurtkalar', 'erkaklar-kurtkalar', 105),
  ('erkaklar', 'Kostyumlar', 'erkaklar-kostyumlar', 106),
  ('erkaklar', 'Poyabzallar', 'erkaklar-poyabzallar', 107),
  ('ayollar', 'Ko‘ylaklar va liboslar', 'ayollar-liboslar', 201),
  ('ayollar', 'Toplar va bluzkalar', 'ayollar-toplar', 202),
  ('ayollar', 'Shimlar', 'ayollar-shimlar', 203),
  ('ayollar', 'Jinsilar', 'ayollar-jinsilar', 204),
  ('ayollar', 'Yubkalar', 'ayollar-yubkalar', 205),
  ('ayollar', 'Ustki kiyimlar', 'ayollar-ustki-kiyimlar', 206),
  ('ayollar', 'Poyabzallar', 'ayollar-poyabzallar', 207),
  ('ayollar', 'Sumkalar', 'ayollar-sumkalar', 208),
  ('bolalar', 'O‘g‘il bolalar kiyimi', 'bolalar-ogil', 301),
  ('bolalar', 'Qiz bolalar kiyimi', 'bolalar-qiz', 302),
  ('bolalar', 'Chaqaloqlar kiyimi', 'bolalar-chaqaloq', 303),
  ('bolalar', 'Bolalar poyabzali', 'bolalar-poyabzal', 304),
  ('sport', 'Sport kiyimlari', 'sport-kiyimlari', 401),
  ('sport', 'Krossovkalar', 'sport-krossovkalar', 402),
  ('sport', 'Mashg‘ulot aksessuarlari', 'sport-aksessuarlar', 403),
  ('aksessuarlar', 'Soatlar', 'aksessuarlar-soatlar', 501),
  ('aksessuarlar', 'Kamarlar', 'aksessuarlar-kamarlar', 502),
  ('aksessuarlar', 'Ko‘zoynaklar', 'aksessuarlar-kozoynaklar', 503),
  ('aksessuarlar', 'Sumkalar', 'aksessuarlar-sumkalar', 504)
) AS category(parent_slug, name, slug, display_order)
JOIN public.categories AS parent ON parent.slug = category.parent_slug
ON CONFLICT (slug) DO NOTHING;
