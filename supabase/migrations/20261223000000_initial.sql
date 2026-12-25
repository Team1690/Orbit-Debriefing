-- The database is shared with other Orbit 1690 apps. This one keeps to its own
-- schema, which Supabase's public web API does not serve, and its server signs in
-- as a role that can reach nothing else. The role gets its password separately;
-- see scripts/new-database-password.ts.
create role debrief_app nologin;
alter role debrief_app set statement_timeout = '10s';

create schema debrief;
revoke all on schema debrief from public;

create table debrief.topics (
  "id" integer generated always as identity primary key,
  "name" text not null,
  "goals" text not null default ''
);

create table debrief.categories (
  "id" integer generated always as identity primary key,
  "topicId" integer not null references debrief.topics on delete cascade,
  "name" text not null
);
create index on debrief.categories ("topicId");

create table debrief.sessions (
  "id" integer generated always as identity primary key,
  "topicId" integer not null references debrief.topics on delete cascade,
  "type" text not null check ("type" in ('briefing', 'debriefing')),
  "title" text not null,
  "date" text not null check ("date" ~ '^\d{4}-\d{2}-\d{2}$'),
  "plan" text not null default ''
);
create index on debrief.sessions ("topicId");

create table debrief.notes (
  "id" integer generated always as identity primary key,
  "topicId" integer not null references debrief.topics on delete cascade,
  "sessionId" integer references debrief.sessions on delete cascade,
  "categoryId" integer references debrief.categories on delete set null,
  "title" text not null,
  "description" text not null default '',
  "suggestedBy" text not null default '',
  "date" text not null check ("date" ~ '^\d{4}-\d{2}-\d{2}$')
);
create index on debrief.notes ("topicId");
create index on debrief.notes ("sessionId");
create index on debrief.notes ("categoryId");

create table debrief."permanentNotes" (
  "id" integer generated always as identity primary key,
  "topicId" integer references debrief.topics on delete cascade,
  "title" text not null,
  "description" text not null default ''
);
create index on debrief."permanentNotes" ("topicId");

create table debrief.reviews (
  "noteId" integer not null references debrief.notes on delete cascade,
  "sessionId" integer not null references debrief.sessions on delete cascade,
  "status" text not null check ("status" in ('improved', 'partial', 'not')),
  primary key ("noteId", "sessionId")
);
create index on debrief.reviews ("sessionId");

create table debrief.suggestions (
  "id" integer generated always as identity primary key,
  "sessionId" integer not null references debrief.sessions on delete cascade,
  "categoryId" integer references debrief.categories on delete set null,
  "title" text not null,
  "description" text not null default '',
  "author" text not null default ''
);
create index on debrief.suggestions ("sessionId");
create index on debrief.suggestions ("categoryId");

create table debrief.logins (
  "tokenHash" text primary key,
  "expiresAt" timestamptz not null
);

create table debrief."loginFailures" (
  "id" integer generated always as identity primary key,
  "address" text not null,
  "at" timestamptz not null default now()
);
create index on debrief."loginFailures" ("address", "at");

-- Counts changes, so open screens can cheaply ask whether anything is new.
create table debrief.version (
  "only" boolean primary key default true check ("only"),
  "number" integer not null
);
insert into debrief.version ("number") values (1);

create function debrief.count_change() returns trigger language plpgsql set search_path = '' as $$
begin
  update debrief.version set "number" = "number" + 1;
  return null;
end $$;
revoke all on function debrief.count_change() from public;

do $$
declare
  name text;
begin
  foreach name in array array['topics', 'categories', 'sessions', 'notes', 'permanentNotes', 'reviews', 'suggestions'] loop
    execute format(
      'create trigger count_change after insert or update or delete on debrief.%I
       for each statement execute function debrief.count_change()', name);
  end loop;

  -- Row level security closes every table to all roles but the app's own.
  for name in select tablename from pg_tables where schemaname = 'debrief' loop
    execute format('alter table debrief.%I enable row level security', name);
    execute format('create policy app_only on debrief.%I to debrief_app using (true) with check (true)', name);
  end loop;
end $$;

grant usage on schema debrief to debrief_app;
grant select, insert, update, delete on all tables in schema debrief to debrief_app;
grant execute on function debrief.count_change() to debrief_app;
