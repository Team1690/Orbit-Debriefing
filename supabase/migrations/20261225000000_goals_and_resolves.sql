-- What the team decided to do about a note.
alter table debrief.notes add column "resolve" text not null default '';

-- Goals get rows of their own, so each debriefing can mark each one.
-- The old text stays in topics.goals, which the app no longer changes.
create table debrief.goals (
  "id" integer generated always as identity primary key,
  "topicId" integer not null references debrief.topics on delete cascade,
  "title" text not null
);
create index on debrief.goals ("topicId");

insert into debrief.goals ("topicId", "title")
select t."id", btrim(line, E' \t\r')
from debrief.topics t, unnest(string_to_array(t."goals", E'\n')) with ordinality as lines(line, position)
where btrim(line, E' \t\r') <> ''
order by t."id", position;

-- How a goal went in one debriefing. "accomplished" is null while it is not marked,
-- so a mark pressed by mistake can be taken back without losing the resolve.
create table debrief."goalMarks" (
  "goalId" integer not null references debrief.goals on delete cascade,
  "sessionId" integer not null references debrief.sessions on delete cascade,
  "accomplished" boolean,
  "resolve" text not null default '',
  primary key ("goalId", "sessionId")
);
create index on debrief."goalMarks" ("sessionId");

do $$
declare
  name text;
begin
  foreach name in array array['goals', 'goalMarks'] loop
    execute format(
      'create trigger count_change after insert or update or delete on debrief.%I
       for each statement execute function debrief.count_change()', name);
    execute format('alter table debrief.%I enable row level security', name);
    execute format('create policy app_only on debrief.%I to debrief_app using (true) with check (true)', name);
    execute format('grant select, insert, update, delete on debrief.%I to debrief_app', name);
  end loop;
end $$;
