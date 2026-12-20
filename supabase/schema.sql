-- Общая библиотека msc в Supabase.
-- Читать могут все. Добавлять новые треки и просить удалить — все (с лимитами).
-- Менять и удалять — только владелец: пользователь, чей id записан в таблицу admins.
-- Любой другой вошедший (если регистрация в Supabase вдруг открыта) и анонимный вход владельцем не считаются.
--
-- После первого запуска (или обновления до Лиры 2.0.1) добавьте себя — один раз, в SQL Editor:
--   insert into public.admins (user_id) select id from auth.users where email = 'ВАШ_EMAIL';
-- И проверьте в Authentication → Sign In / Providers, что «Allow new users to sign up» и
-- «Allow anonymous sign-ins» выключены.

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
-- Политик нет: таблицу видно и можно менять только из SQL Editor (через is_admin — на чтение).
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
     and exists (select 1 from public.admins a where a.user_id = auth.uid())
$$;
grant execute on function public.is_admin() to anon, authenticated;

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

-- Форма meta: название и исполнитель — строки разумной длины, альбом и длительность — своего типа.
-- not valid: уже лежащие строки не проверяются, только новые и изменённые (аудит A-02).
alter table public.tracks drop constraint if exists meta_shape;
alter table public.tracks add constraint meta_shape check (
  jsonb_typeof(meta) = 'object'
  and jsonb_typeof(meta -> 'title') = 'string' and char_length(meta ->> 'title') between 1 and 300
  and jsonb_typeof(meta -> 'artist') = 'string' and char_length(meta ->> 'artist') <= 300
  and coalesce(jsonb_typeof(meta -> 'album'), 'null') in ('string', 'null')
  and coalesce(char_length(meta ->> 'album'), 0) <= 300
  and coalesce(jsonb_typeof(meta -> 'duration'), 'null') in ('number', 'null')
) not valid;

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
      -- недозалитых треков (без finish_track) не больше 20 разом (аудит A-04)
      if (select count(*) from public.tracks
           where not ready and created_at > now() - interval '1 hour') >= 20 then
        raise exception 'Слишком много незаконченных загрузок, попробуйте позже';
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
  ) and path ~ ('^[0-9a-f-]{36}/('
       || 'audio\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|weba|mp4|webm)'
       || '|cover\.(jpg|jpeg|png|webp|gif|avif)'
       || '|background\.(jpg|jpeg|png|webp|gif|avif|mp4|webm|mov|m4v)'
       || '|lyrics\.(lrc|txt))$')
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
-- Только типы, которые Лира сама заливает: музыка, картинки, видео-фон, текст, шрифты (аудит A-04).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tracks', 'tracks', true, 52428800, array[
  'audio/*', 'video/mp4', 'video/webm', 'video/quicktime',
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'text/plain', 'font/ttf', 'font/otf', 'font/woff', 'font/woff2'
])
on conflict (id) do update set public = true, file_size_limit = 52428800,
  allowed_mime_types = excluded.allowed_mime_types;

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

-- ── Лайки и плейлисты между своими устройствами ──
-- Строка — зашифрованная на устройстве коробка; имя знает только тот, у кого есть ключ.
-- Напрямую таблица закрыта: только функции ниже, по точному имени коробки.
create table if not exists public.sync_boxes (
  id text primary key check (id ~ '^[0-9a-f]{64}$'),
  rev bigint not null default 1,
  data text not null check (length(data) <= 200000),
  updated_at timestamptz not null default now()
);
alter table public.sync_boxes enable row level security;
revoke all on public.sync_boxes from anon, authenticated;

create or replace function public.sync_get(box text, known bigint) returns json
language sql stable security definer set search_path = public as $$
  -- версия та же — сами данные не гоняем
  select json_build_object('rev', rev, 'data', case when rev = known then null else data end) from sync_boxes where id = box;
$$;

-- expect — версия, поверх которой пишем (0 — коробки ещё нет). Новая версия или null: кто-то успел раньше.
create or replace function public.sync_put(box text, expect bigint, body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare now_rev bigint;
begin
  if expect = 0 then
    delete from sync_boxes where updated_at < now() - interval '1 year';
    if (select count(*) from sync_boxes) >= 1500 then raise exception 'Место для синхронизации кончилось'; end if;
    insert into sync_boxes (id, data) values (box, body) on conflict (id) do nothing returning rev into now_rev;
  else
    update sync_boxes set data = body, rev = rev + 1, updated_at = now() where id = box and rev = expect returning rev into now_rev;
  end if;
  return now_rev;
end $$;

create or replace function public.sync_drop(box text) returns void
language sql security definer set search_path = public as $$
  delete from sync_boxes where id = box;
$$;

revoke all on function public.sync_get(text, bigint), public.sync_put(text, bigint, text), public.sync_drop(text) from public;
grant execute on function public.sync_get(text, bigint), public.sync_put(text, bigint, text), public.sync_drop(text) to anon, authenticated;
