-- =====================================================================
--  HikeDex — group hiking server setup (Supabase)
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  Safe to run more than once.
--
--  What it creates:
--    groups          a hiking group with a 6-character invite code
--    members         who is in which group (display name only, no email)
--    messages        chat, quick statuses, shared routes/waypoints (kept 7 days)
--    last_locations  each member's latest position (deleted 24 h after it stops updating)
--  Security: Row Level Security — you can only see groups you belong to.
--  Live locations travel over private Realtime "broadcast" channels that only
--  members of the group can join.
-- =====================================================================

-- ---------- Tables ----------
create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  code        text unique not null,
  name        text not null check (char_length(name) between 1 and 60),
  created_by  uuid not null default auth.uid() references auth.users on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists public.members (
  group_id      uuid not null references public.groups on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 40),
  joined_at     timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.messages (
  id          uuid primary key,                        -- made by the phone, so the same message
                                                       -- arriving twice (server + radio) is ignored
  group_id    uuid not null references public.groups on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  kind        text not null check (kind in ('chat', 'status', 'route', 'waypoint', 'meet', 'alert')),
  body        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists messages_group_time on public.messages (group_id, created_at);

create table if not exists public.last_locations (
  group_id    uuid not null references public.groups on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  lat         double precision not null,
  lng         double precision not null,
  alt         double precision,
  acc         double precision,
  updated_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- ---------- Table access for signed-in users ----------
-- (Row Level Security below still decides WHICH rows each person can touch.)
grant select                          on public.groups         to authenticated;
grant select, update, delete          on public.members        to authenticated;
grant select, insert                  on public.messages       to authenticated;
grant select, insert, update, delete  on public.last_locations to authenticated;
revoke all on public.groups, public.members, public.messages, public.last_locations from anon;

-- ---------- Helper: am I in this group? ----------
create or replace function public.is_member(gid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where group_id = gid and user_id = auth.uid());
$$;

-- ---------- Row Level Security ----------
alter table public.groups         enable row level security;
alter table public.members        enable row level security;
alter table public.messages       enable row level security;
alter table public.last_locations enable row level security;

drop policy if exists "members read group"   on public.groups;
create policy "members read group"   on public.groups  for select to authenticated using (public.is_member(id));

drop policy if exists "members read members" on public.members;
create policy "members read members" on public.members for select to authenticated using (public.is_member(group_id));
drop policy if exists "rename myself"        on public.members;
create policy "rename myself"        on public.members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "leave group"          on public.members;
create policy "leave group"          on public.members for delete to authenticated using (user_id = auth.uid());

drop policy if exists "members read messages" on public.messages;
create policy "members read messages" on public.messages for select to authenticated using (public.is_member(group_id));
drop policy if exists "members post messages" on public.messages;
create policy "members post messages" on public.messages for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(group_id));

drop policy if exists "members read locations" on public.last_locations;
create policy "members read locations" on public.last_locations for select to authenticated using (public.is_member(group_id));
drop policy if exists "post my location"       on public.last_locations;
create policy "post my location"       on public.last_locations for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(group_id));
drop policy if exists "update my location"     on public.last_locations;
create policy "update my location"     on public.last_locations for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(group_id));
drop policy if exists "delete my location"     on public.last_locations;
create policy "delete my location"     on public.last_locations for delete to authenticated using (user_id = auth.uid());

-- ---------- Actions the app calls ----------
-- Create a group (you become its first member). Returns the new group.
create or replace function public.create_group(group_name text, my_name text)
returns public.groups language plpgsql security definer set search_path = public as $$
declare
  g public.groups;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- no 0/O or 1/I mix-ups
  new_code text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  loop
    new_code := '';
    for i in 1..6 loop
      new_code := new_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.groups where code = new_code);
  end loop;
  insert into public.groups (code, name, created_by) values (new_code, trim(group_name), auth.uid()) returning * into g;
  insert into public.members (group_id, user_id, display_name) values (g.id, auth.uid(), trim(my_name));
  return g;
end $$;

-- Join with an invite code (or update your name if already in). Returns the group.
create or replace function public.join_group(invite_code text, my_name text)
returns public.groups language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into g from public.groups where code = upper(trim(invite_code));
  if not found then raise exception 'No group with that code'; end if;
  insert into public.members (group_id, user_id, display_name) values (g.id, auth.uid(), trim(my_name))
    on conflict (group_id, user_id) do update set display_name = excluded.display_name;
  return g;
end $$;

-- Leave a group. When the last member leaves, the group is deleted.
create or replace function public.leave_group(gid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.last_locations where group_id = gid and user_id = auth.uid();
  delete from public.members where group_id = gid and user_id = auth.uid();
  delete from public.groups g where g.id = gid and not exists (select 1 from public.members m where m.group_id = gid);
end $$;

-- Member list for a group you're in.
create or replace function public.list_members(gid uuid)
returns table (user_id uuid, display_name text, joined_at timestamptz, is_me boolean)
language sql stable security definer set search_path = public as $$
  select m.user_id, m.display_name, m.joined_at, m.user_id = auth.uid()
  from public.members m
  where m.group_id = gid and public.is_member(gid)
  order by m.joined_at;
$$;

-- Housekeeping: drop old locations (24 h) and messages (7 days). The app calls this now and then.
create or replace function public.cleanup_old()
returns void language sql security definer set search_path = public as $$
  delete from public.last_locations where updated_at < now() - interval '24 hours';
  delete from public.messages       where created_at < now() - interval '7 days';
$$;

-- Keep-awake ping (free Supabase projects pause after a week with no activity).
create or replace function public.ping()
returns text language sql stable as $$ select 'ok'::text; $$;

revoke all on function public.create_group(text, text), public.join_group(text, text), public.leave_group(uuid),
  public.list_members(uuid), public.cleanup_old() from public, anon;
grant execute on function public.create_group(text, text), public.join_group(text, text), public.leave_group(uuid),
  public.list_members(uuid), public.cleanup_old(), public.is_member(uuid) to authenticated;
grant execute on function public.ping() to anon, authenticated;

-- ---------- Live location channels (private Realtime broadcast) ----------
-- Channel names look like "group:<group id>". Only members may listen or send.
drop policy if exists "hikedex members receive" on realtime.messages;
create policy "hikedex members receive" on realtime.messages for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and split_part(realtime.topic(), ':', 1) = 'group'
    and public.is_member(nullif(split_part(realtime.topic(), ':', 2), '')::uuid)
  );
drop policy if exists "hikedex members send" on realtime.messages;
create policy "hikedex members send" on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and split_part(realtime.topic(), ':', 1) = 'group'
    and public.is_member(nullif(split_part(realtime.topic(), ':', 2), '')::uuid)
  );
