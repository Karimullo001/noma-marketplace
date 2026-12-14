alter table public.products add column if not exists clothing_type text
  check (clothing_type is null or char_length(trim(clothing_type)) between 1 and 80);
