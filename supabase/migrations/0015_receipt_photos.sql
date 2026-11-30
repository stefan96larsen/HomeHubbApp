-- Receipt photos, kept 30 days (owner's decision 30 Nov 2026) so the family can look at the
-- receipt after scanning. A small compressed copy per page is stored in a PRIVATE bucket
-- under "<household_id>/<receipt_id>/<n>.jpg"; only members of that household can read,
-- add or delete them. The app deletes photos older than 30 days (see useSpending.ts).

alter table public.spending_receipts
  add column photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 4);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipt-photos', 'receipt-photos', false, 409600, array['image/jpeg'])
on conflict (id) do nothing;

create policy "household reads its receipt photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipt-photos'
    and (storage.foldername(name))[1] in (select m.household_id::text from public.members m where m.user_id = (select auth.uid()))
  );

create policy "household adds receipt photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'receipt-photos'
    and (storage.foldername(name))[1] in (select m.household_id::text from public.members m where m.user_id = (select auth.uid()))
  );

create policy "household deletes its receipt photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'receipt-photos'
    and (storage.foldername(name))[1] in (select m.household_id::text from public.members m where m.user_id = (select auth.uid()))
  );
