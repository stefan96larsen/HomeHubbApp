# Several families: build plan

Owner's go-ahead 1 Dec 2026. One phase per PR, in this order; tick a phase off here in the PR that finishes it.

## Decisions (owner, 1 Dec 2026)

- The **app owner** (`public.app_owners`, set by SQL only) creates and deletes families, and can add, edit and remove
  people in any family. Each family also has its **own admin(s)**, who manage their own people as before.
- The owner sees other families' **names, people, e-mails and last login only**, never their lists, meals or spending:
  data tables stay scoped by `private.is_member(household_id)`, and the owner is not a member of other families. One
<<<<<<< HEAD
  account belongs to exactly one family (`members.user_id` is the primary key). Caveat (review, PR #29): because the
  owner can set another family's passwords, they _could_ sign in as that person; every such change is logged in
  `owner_log` and in that family's `admin_log`. Accepted with the "owner + family admin" decision.
=======
  account belongs to exactly one family (`members.user_id` is the primary key).
>>>>>>> origin/main
- A new family starts with the **standard categories and the four store layouts** (copied by
  `admin_create_household`), nothing else.
- Deleting a family can't be undone (no backups on Free): the app asks for the family's name, and the owner's own
  family can't be deleted. Order: log → block the accounts → remove its receipt photos → delete the family (cascades
  all its rows) → delete the accounts.
- **E-mail invites wait** until the owner sets up custom SMTP (Supabase's built-in mailer only reaches the project
  team). Until then the owner or family admin sets a password and passes it on, as today.

## Phases

<<<<<<< HEAD
- [x] **1. Database** (`0025_families.sql`): `app_owners`, `owner_log` (no FK to households, so it outlives a
      deleted family), `admin_create_household`, `admin_delete_household` (server key only; refuses a family an owner
      belongs to), and `handle_new_user` without the "first household" fallback + consuming invitations on both paths.
- [x] **2. Server** (`admin-users`): an optional `household_id` on every action (another family ⇒ caller must be an
=======
- [ ] **1. Database** (`0025_families.sql`): `app_owners`, `owner_log` (no FK to households, so it outlives a
      deleted family), `admin_create_household`, `admin_delete_household` (server key only; refuses a family an owner
      belongs to), and `handle_new_user` without the "first household" fallback + consuming invitations on both paths.
- [ ] **2. Server** (`admin-users`): an optional `household_id` on every action (another family ⇒ caller must be an
>>>>>>> origin/main
      owner; such actions also go to `owner_log`), plus `families`, `create_family` (family + first person as admin)
      and `delete_family`. Rules in `rules.ts` with tests.
- [ ] **3. App**: Settings → **Familier** (owners only): list, "Opret familie", open a family in the existing admin
      sheet, "Slet familie" with the name typed to confirm.
- [ ] **4. Invites by e-mail** (after SMTP): `inviteUserByEmail` through the same audit-first handshake, a "Vælg
      adgangskode" screen for the link, and "Glemt adgangskode?" on the login page. The link opens in Safari: set the
      password there, then add Homie to the home screen and log in.
