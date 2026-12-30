begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('neural-sources','neural-sources',false,1500000,array['text/plain']);
-- Server archives immutable text with a server-only credential. No user write policies.
create policy neural_sources_read on storage.objects for select to authenticated using (
 bucket_id='neural-sources' and exists (
 select 1 from neural.spaces s where s.id::text=split_part(storage.objects.name,'/',1)
 ));
commit;
