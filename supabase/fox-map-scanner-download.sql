-- Grant authenticated FOX R4s and the site admin access to this release only.
create policy "FOX Map Scanner 0.29 download"
on storage.objects for select to authenticated
using (
  bucket_id = 'fox-companion-private'
  and name = 'FOX-Map-Scanner-0.29.apk'
  and exists (
    select 1
    from public.profiles as profile
    where profile.id = (select auth.uid())
      and (profile.r4_editor or profile.is_admin)
  )
);
