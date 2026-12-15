-- Submission detail fields for learning resources.
-- Run in the Supabase SQL editor (Dashboard → SQL → New query → Run).
alter table public.learning_resources
  add column if not exists lr_description text,
  add column if not exists learning_competency text,
  add column if not exists melc text,
  add column if not exists number_of_pages text,
  add column if not exists duration text,
  add column if not exists resource_link text,
  add column if not exists supporting_documents_link text;
