-- Public reads for email clients. Do not grant browser upload policies.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('htg-email-images','htg-email-images',true,4194304,array['image/jpeg','image/png'])
on conflict(id) do nothing;
