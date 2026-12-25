# Orbit 1690 Debrief

Debriefings for the team. Notes from one debriefing come back in the next one, where you mark each as
improved, partially improved or not improved.

The site runs on Vercel and keeps its data in Supabase.

## How it works

| | Everyone | Admins |
|---|---|---|
| See topics, goals, notes, resolves and debriefings | yes | yes |
| Export a topic's goals and live notes | yes | yes |
| Suggest a note in a debriefing | yes | writes notes directly |
| See, approve, edit or delete suggestions | | yes |
| Create and change everything else | | yes |

- **Live notes** come back in every debriefing until two debriefings in a row mark them Improved. Then they leave the
  topic, but stay visible in the debriefings where they were marked. Any other mark, or none, starts the count again.
- A debriefing never shows marks from later debriefings.
- In a debriefing, the bar at the bottom adds a note with Enter. Shift+Enter starts a new line.
- To change or delete a note, goal, permanent note or suggestion, double-click it.
- **Resolve mode**, at the top of a debriefing, puts a box under every note for what to do about it. It saves by itself.
  The resolve is part of the note and shows wherever the note does.
- **Goals** are marked accomplished or not in each debriefing, and start unmarked in the next one. A goal that was not
  accomplished gets a resolve too. It stays on the topic's page until a later debriefing marks the goal accomplished.
- **Permanent notes** belong to one topic or to every topic, and show in all their debriefings.
- Dates decide the order. A debriefing only asks about notes from debriefings before it.
- Changes show up on every open screen within a few seconds. A screen left alone for five minutes checks every 15 seconds.
- Anyone with the site's address can read everything except suggestions, and can send suggestions.

## Settings in Vercel

Under the project's Settings, Environment Variables, for Production. Redeploy after changing one.

| Variable | Value |
|---|---|
| `ADMIN_PASSWORD` | the admin password. Changing it signs every admin out. |
| `DATABASE_PASSWORD` | the password of the app's own database login. Don't type one: the command below makes it. |

Both are secrets: never put them in the code.

To give the app a new database password, run this and follow the two steps it prints:

```powershell
node scripts/new-database-password.ts
```

## Put a new version online

Push to the `main` branch on GitHub. Vercel builds it and updates the site by itself. If the build fails, the site stays
on the version before it.

Two things are not automatic:

- Tests. Run `npm test` and `npm run typecheck` before you push.
- Database changes. Run a new file from `supabase/migrations/` on Supabase before you push the code that needs it.

## Your data

The app shares the Orbit 1690 Supabase project with the team management app. Its tables are in their own `debrief`
schema: in Supabase's Table Editor, switch the schema from `public` to `debrief` to see them. The app signs in as
`debrief_app`, which can't read or change the management app's tables.

Pausing, restoring or deleting that Supabase project affects both apps. Supabase's free plan pauses a project after about
a week without use, and has no automatic backups, so export notes you can't lose.

## Change the code

You need [Node.js](https://nodejs.org) 22.18 or newer. Copy `.env.example` to `.env` and choose a password, then:

```powershell
npm install
npm run dev
```

Open http://localhost:5173. This uses its own practice data in the `data` folder, never the live site's.

`npm test` and `npm run typecheck` check the code.

- `shared/`: the rules for which notes are live and carried forward, and the export format
- `server/`: the API and admin sign-in. `vercel.ts` starts it on the live site, `dev.ts` on your computer.
- `src/`: the screens
- `supabase/migrations/`: the database tables. To change them, add a new file and run it on Supabase too.
  Some things are left from earlier versions and no longer used: the `description`, `suggestedBy`, `author` and `plan`
  columns, `goals` in `topics` (goals now have their own table), and `sessions` of type `briefing`.
- `scripts/build.ts`: packs everything for Vercel
