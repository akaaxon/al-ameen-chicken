-- Arabic / English menu. The existing columns stay the main ones (the
-- dashboard edits them); these hold the other language and the site falls
-- back to the main column when one is empty.
--   products.name        mostly English     -> name_ar for Arabic
--   products.name_en     only for products whose name is in Arabic
--   products.description mostly Arabic      -> description_en for English
--   categories.title / description English -> title_ar / description_ar

alter table private.products
  add column if not exists name_ar        text,
  add column if not exists name_en        text,
  add column if not exists description_en text;

alter table private.categories
  add column if not exists title_ar       text,
  add column if not exists description_ar text;
