-- Only allow authenticated users to report active listings owned by someone else.
-- Keep the rule in RLS so direct API requests cannot bypass the UI checks.
drop policy if exists "Users can submit reports for listings" on public.listing_reports;

create policy "Users can submit reports for active listings"
on public.listing_reports
for insert
to authenticated
with check (
  reporter_id = (select auth.uid())
  and status = 'pending'
  and exists (
    select 1
    from public.listings l
    where l.id = listing_reports.listing_id
      and l.status = 'active'
      and l.seller_id <> (select auth.uid())
  )
);
