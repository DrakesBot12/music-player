-- Общая библиотека msc в Supabase.
-- Читать могут все. Добавлять новые треки и просить удалить — все (с лимитами).
-- Менять и удалять — только вошедший владелец (регистрация закрыта, аккаунт создаётся в панели Supabase).

create or replace function public.is_admin() returns boolean
language sql stable as $$ select coalesce(auth.role() = 'authenticated', false) $$;

-- ── треки ─────────────────────────────────────────────────────────
create table if not exists public.tracks (
  id uuid primary key,
  meta jsonb not null,
  audio_file text not null check (audio_file ~ '^audio\.[a-z0-9]{1,5}$'),
  cover_file text check (cover_file is null or cover_file ~ '^cover\.[a-z0-9]{1,5}$'),
  background_file text check (background_file is null or background_file ~ '^background\.[a-z0-9]{1,5}$'),
  has_lyrics boolean not null default false,
  has_plain boolean not null default false,
  rev bigint not null default 0,
  ready boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meta_size check (pg_column_size(meta) < 400000)
);
alter table public.tracks enable row level security;

create or replace function public.tracks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_admin() then
      new.ready := false;
      new.created_at := now();
      if (select count(*) from public.tracks where created_at > now() - interval '1 hour') >= 300 then
        raise exception 'Слишком много загрузок за час, попробуйте позже';
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists tracks_guard on public.tracks;
create trigger tracks_guard before insert or update on public.tracks
  for each row execute function public.tracks_guard();

drop policy if exists tracks_read on public.tracks;
create policy tracks_read on public.tracks for select using (ready or public.is_admin());
drop policy if exists tracks_add on public.tracks;
create policy tracks_add on public.tracks for insert with check (true);
drop policy if exists tracks_edit on public.tracks;
create policy tracks_edit on public.tracks for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists tracks_remove on public.tracks;
create policy tracks_remove on public.tracks for delete using (public.is_admin());

grant select, insert on public.tracks to anon, authenticated;
grant update, delete on public.tracks to authenticated;

-- Загрузка закончена: трек появляется у всех, только если аудио действительно залито.
create or replace function public.finish_track(track_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  update public.tracks t set ready = true
   where t.id = track_id and not t.ready
     and t.created_at > now() - interval '1 hour'
     and exists (select 1 from storage.objects o
                  where o.bucket_id = 'tracks' and o.name = t.id::text || '/' || t.audio_file)
  returning true into ok;
  return coalesce(ok, false);
end $$;
grant execute on function public.finish_track(uuid) to anon, authenticated;

-- Можно ли залить файл: только в папку своего незаконченного трека (меньше часа назад).
create or replace function public.can_upload(path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tracks t
     where t.id::text = split_part(path, '/', 1)
       and not t.ready
       and t.created_at > now() - interval '1 hour'
  ) and path ~ '^[0-9a-f-]{36}/(audio|cover|background|lyrics)\.[a-z0-9]{1,5}$'
$$;
grant execute on function public.can_upload(text) to anon, authenticated;

-- ── общие данные: плейлисты, стили, шрифты ────────────────────────
create table if not exists public.shared (
  id int primary key check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.shared enable row level security;
insert into public.shared (id) values (1) on conflict do nothing;
drop policy if exists shared_read on public.shared;
create policy shared_read on public.shared for select using (true);
drop policy if exists shared_edit on public.shared;
create policy shared_edit on public.shared for update using (public.is_admin()) with check (public.is_admin());
grant select on public.shared to anon, authenticated;
grant update on public.shared to authenticated;

-- ── запросы на удаление ───────────────────────────────────────────
create table if not exists public.delete_requests (
  id bigint generated always as identity primary key,
  track_id uuid not null references public.tracks(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 1000),
  created_at timestamptz not null default now()
);
alter table public.delete_requests enable row level security;

create or replace function public.requests_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from public.delete_requests where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Слишком много запросов за час, попробуйте позже';
  end if;
  return new;
end $$;
drop trigger if exists requests_guard on public.delete_requests;
create trigger requests_guard before insert on public.delete_requests
  for each row execute function public.requests_guard();

drop policy if exists requests_add on public.delete_requests;
create policy requests_add on public.delete_requests for insert with check (true);
drop policy if exists requests_read on public.delete_requests;
create policy requests_read on public.delete_requests for select using (public.is_admin());
drop policy if exists requests_remove on public.delete_requests;
create policy requests_remove on public.delete_requests for delete using (public.is_admin());
grant insert on public.delete_requests to anon, authenticated;
grant select, delete on public.delete_requests to authenticated;

-- ── файлы ─────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('tracks', 'tracks', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = 52428800;

drop policy if exists "tracks read" on storage.objects;
create policy "tracks read" on storage.objects for select using (bucket_id = 'tracks');
drop policy if exists "tracks upload" on storage.objects;
create policy "tracks upload" on storage.objects for insert
  with check (bucket_id = 'tracks' and (public.is_admin() or public.can_upload(name)));
drop policy if exists "tracks change" on storage.objects;
create policy "tracks change" on storage.objects for update
  using (bucket_id = 'tracks' and public.is_admin()) with check (bucket_id = 'tracks' and public.is_admin());
drop policy if exists "tracks delete" on storage.objects;
create policy "tracks delete" on storage.objects for delete
  using (bucket_id = 'tracks' and public.is_admin());
