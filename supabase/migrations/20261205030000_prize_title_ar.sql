-- The CMS now edits both languages side by side, so give each column one
-- language: products.name = English, name_ar = Arabic, description = Arabic,
-- description_en = English. The 5 products whose main name was Arabic move
-- their English name (name_en) into name; name_en is no longer used.

update private.products
set name = name_en, name_en = null
where name_en is not null;

-- Rewards get an Arabic title too (falls back to title when empty)
alter table private.prizes add column if not exists title_ar text;
