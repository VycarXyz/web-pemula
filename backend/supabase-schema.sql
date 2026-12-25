create table if not exists public.video_likes (
  user_id text not null,
  video_key text not null,
  video_src text not null,
  poster_src text,
  collection_name text not null default '',
  credit text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, video_key)
);

alter table public.video_likes enable row level security;

revoke all on public.video_likes from anon, authenticated;
grant select, insert, update, delete on public.video_likes to service_role;

drop policy if exists "Users can read their own video likes" on public.video_likes;
drop policy if exists "Users can add their own video likes" on public.video_likes;
drop policy if exists "Users can update their own video likes" on public.video_likes;
drop policy if exists "Users can delete their own video likes" on public.video_likes;

create table if not exists public.video_comments (
  id bigint generated always as identity primary key,
  user_id text not null,
  video_key text not null,
  author_name text not null default 'Pengunjung',
  content text not null check (char_length(content) between 1 and 1000),
  created_at timestamptz not null default now(),
  constraint video_comments_content_not_blank check (char_length(btrim(content)) > 0)
);

create index if not exists video_comments_video_created_at_idx
  on public.video_comments (video_key, created_at desc);

alter table public.video_comments enable row level security;

revoke all on public.video_comments from anon, authenticated;
grant select, insert on public.video_comments to service_role;

create table if not exists public.user_videos (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  title text not null check (char_length(title) between 1 and 120),
  creator_name text not null default '' check (char_length(creator_name) <= 600),
  creator_photo_url text,
  account_name text not null default '',
  account_photo_url text,
  hashtags text not null default '',
  storage_path text not null unique,
  video_url text not null,
  poster_url text,
  created_at timestamptz not null default now()
);
alter table public.user_videos add column if not exists poster_url text;
alter table public.user_videos add column if not exists hashtags text not null default '';
alter table public.user_videos add column if not exists creator_photo_url text;
alter table public.user_videos add column if not exists account_name text not null default '';
alter table public.user_videos add column if not exists account_photo_url text;

alter table public.user_videos
  add column if not exists creator_name text not null default '' check (char_length(creator_name) <= 600);

create index if not exists user_videos_created_at_idx
  on public.user_videos (created_at desc);

alter table public.user_videos enable row level security;

revoke all on public.user_videos from anon, authenticated;
grant select, insert on public.user_videos to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('user-videos', 'user-videos', true, 52428800, array['video/mp4'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
