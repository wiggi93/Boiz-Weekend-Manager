# Boiz Weekend Manager — Agent Instructions

You are working on a React + Vite frontend with a PocketBase backend that powers a private "boys' weekend" event-tracking PWA. Real users are the maintainer (`@wiggi93`) and a handful of his friends.

## Tech stack at a glance

- **Frontend**: React 18, Vite 6, vite-plugin-pwa, lucide-react. `src/App.jsx` holds the state, realtime and routing; pages live in `src/views/`, games in `src/games/`, shared pieces in `src/ui.jsx` (building blocks), `src/shell.jsx` (navigation), `src/teams.jsx` (couples + team setup), `src/lib/` (points, formatting). API calls in `src/api.js`, modules registry in `src/modules.js`, styling in `src/App.css`. Pages that aren't needed at start are loaded with `lazyView()`. Production = nginx serving the static bundle.
- **Backend**: PocketBase v0.38 in a thin Docker wrapper (`backend/Dockerfile`). Schema lives in `backend/pb_migrations/`, hooks (JS) in `backend/pb_hooks/main.pb.js`. SQLite under `/pb_data` (volume-mounted on the HTPC).
- **Build**: GitHub Actions (`.github/workflows/docker.yml`) builds multi-arch images on every push to `master` and pushes to Docker Hub (`profdrdisco/boiz-weekend-manager`, `profdrdisco/boiz-weekend-backend`). A `deploy` job then calls a Watchtower HTTP API webhook on the HTPC which pulls + recreates the boiz containers automatically. **No manual `docker pull` needed after merging.**
- **Auth model**: PocketBase users with three global roles — `admin` (everything), `host` (can create events), `member` (can only join). Inside an event, the creator can also delegate "event-host" rights via `events.hostUsers` (json array).

## Look

Disco theme ("Dr. Disco"): warm black, cream text, pink (`--amber`, historic name) for everything tappable, gold (`--gold`) for unread badges and points, red only for danger. Page titles and big numbers use `--display` (Shrikhand, `src/shrikhand.woff2`, OFL), everything else the system font. `MirrorBall` (ui.jsx, tiles from `src/lib/mirrorball.js`) is the logo; `hang` puts it on a page. No gradients on buttons, no all-caps labels, text at least 12px. Text on the accent colour is `--on-accent`. Secondary buttons use `--btn` with `--text`, never muted text on a card colour: only disabled controls may look faded (opacity 0.4). Bell and profile sit top right on every page (`TopActions` in shell.jsx); the profile is only reachable there.

## Data model essentials

- `users` (PB auth collection, extended) — `displayName`, `emoji`, `role` (old food/drink/allergy fields here and on `event_members` are unused)
- `events` — name, date, code, active, modules[], hostUsers[], createdBy, ...
- `event_members` — (event, user) join with unique index
- Couples: `events.couples` = [[userA, userB], …], written only via `POST /api/couples/set` (`couples_lib.js`; returning couples are paired again on join). Couple challenges (`challenges.couples`) have one `challenge_entries` row per couple (`user` + `partner`), points go to both; with `challenges.allCouples` couples entered later get it too (`syncChallenges`). In the app `CouplesContext` + `dealTeams`/`coupleTeams` feed all team setups
- `stats` — (event, user) host-set `bonus` points (old `beer`/`mische` counters are unused)
- `competitions` — per event, generic "Wettkampf" (`format` duel|ranking, `pointsWin`, `placePoints`)
- `competition_matches` — one row per result (`sides` + `winner` for duels, `places` for rankings)
- `messages` — chat. Group chat: `event` set, `to` empty. Direct message: `to` set, `event` ALWAYS empty (one conversation per pair across all events; hidden from everyone else by the rules). `photo` is a protected file, `reactions` = {userId: emoji}, written only by `POST /api/chat/react`. Who may write to whom is checked in `friends.pb.js` (friends or a shared event)
- `friends` — one row per pair (`a` asked `b`, pending|accepted), written only via `POST /api/friends/action` (`friends_lib.js`); `GET /api/friends/people` returns friends, requests and people from shared events for the app (`people` in App.jsx)
- Shared links: `/?code=ABC123` joins an event, `/?freund=<userId>` sends a friend request; `stashSharedLink()` (`src/lib/chat.js`) parks them until the account is usable
- Before an event is started (`active` false) guests get countdown, chat, challenges and the planning pages, but no games (`waiting` in App.jsx)
- `jeopardy` — per-event Jeopardy state; `gen` = the running background generation (progress via realtime, null when idle); `boards` = 1 or 2 boards per game (board 2: other categories, doubled values 200–1000; the round stores `boards`/`board`/`split`, questions carry `board`); every round also snapshots its `teams`, so later team changes don't rescore finished rounds; the category catalog (`JEO_CATEGORIES` in `jeopardy_lib.js`, `*` = also in the surprise mix) is the single list for the app's dice (`GET /api/jeopardy/categories`) and for surprise rounds
- Jeopardy "Was fehlt?" category (called "Farbgedächtnis" until the end of 2026, old name still accepted): built by the server from `jeo_colors.js` (single- and multi-colour logos from Simple Icons / gilbarbara-logos, flags from flag-icons; the missing colour, for multi-colour items the one with the largest area, is marked `{C}` in the SVG; each column gets ≥1 multi-colour logo), no AI; colour tiles (`type: 'color'`, `color`) are always worth 300 (board 2: 600). Everybody dials the colour in secret via `POST /api/jeopardy/color` into `jeo_color_guesses` (own row readable only, `qkey` = roundId:qi); handing in is final. Whoever is done (and members who don't play) watches the others live: dialing phones send their colour via `POST /api/jeopardy/color-live` into `jeo_color_live`, readable only for the user ids in `viewers`. Once all guessed (or the host goes on without the missing ones, `color-reveal` step `show`) the guesses move to the public `color.shown` so everybody sees everybody's colour; then the host's `color-reveal` (step `reveal`) scores by CIEDE2000, writes `color.result` and `winners` (one member per best team, or all tied players)
- "Was fehlt?" pictures (`color.kind: 'photo'`): original + greyscale mask (white = missing area), recoloured in the browser with its shading (`src/colorImage.js`). Built-in ones are CC0 / public domain only (`jeo_photos.js` with source per line, files in `public/jeo/`; the repo is public, never add copyrighted pictures). Event hosts upload more in the Jeopardy settings into `jeo_color_images` (protected files, approved users only, general catalog; `event` = uploaded for, drawn first there). A column is 2 pictures (3 with enough own uploads), 1 flag, rest logos
- `jeo_questions` — catalog of every generated Jeopardy question (`catKey`, `level`, `seenBy`, `flagged`); rounds take unseen questions of the current prompt calibration (`calib` = `JEO_CALIB`) from here first, only missing categories are generated (one parallel Claude call per category, see `jeopardy_lib.js`)
- Jeopardy "Zitate" category (who said it?): same catalog, starter set in migration `1753000000_jeopardy_quotes.js`, own prompt (`quotePrompt`), clue = `Bereich: „Zitat“`; one person may have several quotes (dedup by wording, `sameQuote`), and ten new ones are generated after every round it is played in
- `gg_games` — per-event "Gleich gedacht" state (`games` = Partien with teams + rounds), written only by hooks via `POST /api/gg/action` (who may do what: `denied()`); a Partie has `total` rounds with categories drawn by the server (`gg_cats.js`, nobody types or rolls them, every player can move it on), or a `host` who doesn't play and picks or types them (`total` null = open end); `gg_answers` — one private answer per player and round, copied into the round on reveal (`gg_lib.js`)
- `sw_games` — per-event "BoizNames" (internally `stichwort`) state (Partien with teams + fixed clue giver per team, 25-word board, covered words, turns, result), written only by hooks via `POST /api/sw/action` (`sw_lib.js`, word catalog in `sw_words.js`); `sw_secrets` — the Partie's key (word → team/neutral/trap), one row per clue giver (`turn` = Partie id), deleted and published on `game.key` when the Partie ends
- `wz_games` — per-event "BoizTivity" (internally `wortzirkus`) state (Partien with teams, modes, turns with performer/mode/difficulty, scores), written only by hooks via `POST /api/wz/action` (`wz_lib.js`, term catalog with forbidden words in `wz_words.js`); a turn runs as many terms as fit in the time (`turn.cards` = [{w, res ok|skip|tabu|miss, team}], `turn.n` = current term, points booked per term, at most 3 skips per turn); `wz_cards` — the current term under the card key `turnId.n`, one row per person allowed to see it (performer, plus the other teams in explain turns); `wz_strokes` — live drawing chunks under the same card key (hook-guarded creates by the drawing player, streamed via realtime, only the last term's drawing is kept, `turn.drawKey`)
- `party_games` — small party games, one row per event and game (`kind`), written only by hooks via `POST /api/party/action`; shared frame in `party_lib.js` (start/finish/delete/points, secrets, places), rules per game in `<kind>_lib.js`, frontend frame `PARTY_KINDS` in `src/lib/points.js`, `PartyLobby` in `src/games/party.jsx`. A new game = new lib + entry in `KINDS`/`PARTY_KINDS` + module + view, no migration. `party_secrets` — what only one person may see (`key` + `user`; no user = server only), deleted when resolved
- "Boizometer" (kind `skala`): category with a 1–10 scale (`skala_cats.js`), the performer gets a secret number and names an example, the team guesses it (exact 3 points, 1 off 1)
- "Imposter" (kind `imposter`): everybody plays for themselves; secret words by category in `imposter_words.js`, the imposter only sees the category; talk → secret vote → a caught imposter guesses the word → points (`imposter_lib.js`)
- `inbox` — personal notifications (the bell), one row per recipient, written only by `push_lib.notify()`; `users.notifPrefs` holds per-category push switches
- Legacy `notifications` (old event-wide bell feed) is no longer written or shown
- Legacy, hidden, kept only as data: `flunky`, `custom_modules`, `wines`, `ml_*`, `werewolf*` (migrated into competitions by `1751300000_competitions.js`)

API rules enforce that:
- Members can only edit their own stats / profile
- Event hosts can update event live state, modules, score games, kick members
- Only the event creator (or a site admin) can change `createdBy` / `hostUsers` (enforced by a hook guard, see `pb_hooks/main.pb.js`)
- Only site admins can change global user roles

All user-facing notifications go through `notify(app, {users, event, category, title, body, url, tag, actor, inbox})` in `push_lib.js` — it writes the inbox rows and sends the push filtered by each user's prefs. Don't call `sendPushToUsers` directly for new triggers.

## Maintainer's working preferences

1. **Act directly, no permission-asking.** Maintainer has said multiple times he wants commits/pushes/PRs/merges to happen autonomously. Don't ask "should I commit?" — just do it.
2. **Just commit and push to your branch — that's it.** A separate workflow (`.github/workflows/auto-pr.yml`) detects every push to `claude/**`, builds, opens the PR, squash-merges to master, and triggers the docker deploy pipeline. You do NOT need to run `gh pr create` or `gh pr merge` yourself — those would fail anyway because the action's bash sandbox blocks all outbound network. End your task after `git push`; the rest is automatic. The full sequence is:
   ```bash
   git checkout -b <type>/<short-slug>   # or use whatever branch the action put you on
   git add -A
   git commit -m "..."
   git push -u origin HEAD
   ```
3. **One feature = one branch + one PR**, even when working from `master`. Branch names: `feat/...`, `fix/...`, `chore/...`, `perf/...`, `ci/...`.
4. **PR descriptions: include a Summary, What changed, and a Test plan checklist.** Look at recent PRs (`gh pr list --state merged --limit 5`) for the established format.
5. **Speak German in user-facing strings and toasts**; commit messages and PR bodies in English.
6. **Don't add files (esp. docs) unless asked.** Edit existing ones.
7. **PWA + iOS friendliness matters**: respect `100dvh`, safe-area-insets, no zoom (already blocked in `main.jsx`), counters and toggles must feel native (optimistic UI, debounced writes for rapid taps).

## After-merge auto-deploy chain

Push to master → `docker.yml` builds amd64+arm64 → Docker Hub → Watchtower HTTP API on `wt.dr-disco.eu` (token in repo variable `WATCHTOWER_URL` + secret `WATCHTOWER_TOKEN`) → HTPC pulls + recreates `boiz-weekend-backend` first, then `boiz-weekend-manager`. End-to-end ~2 min after merge.

If you change the backend schema or hooks, the Watchtower step will redeploy the backend image which runs new migrations on container start. No manual migration step needed.

## MCP server (`mcp-server/`)

Lets Claude drive the app (create events, toggle modules, start Jeopardy
rounds, record competition results, book kitty expenses, send announcements and chat messages, …). The 21 tools live in
`tools.js` and are shared by two entrypoints:

- **`http.js` — the hosted one (this is what people use).** Runs as the
  4th container `boiz-weekend-mcp` behind Traefik at
  `https://boiz-mcp.dr-disco.eu`, added to Claude as a *Custom Connector*, so
  it works from the phone too. Streamable HTTP + full OAuth 2.1 (auth code +
  PKCE + dynamic client registration) via the SDK's `mcpAuthRouter`.
  **Auth has no shared secret**: the login screen validates each person's own
  Boiz credentials against PocketBase and the issued token carries THAT user's
  PB token, so tools run with their real permissions (unapproved accounts are
  refused). Stateless per-request servers — no session affinity behind the
  proxy. OAuth clients/tokens persist in `/data` (host:
  `~/docker/service_configs/boiz-weekend-mcp`) so a redeploy doesn't drop
  connectors. Talks to PocketBase over the internal docker network.
- **`index.js` — local stdio**, for development:
  `claude mcp add boiz --env BOIZ_EMAIL=… --env BOIZ_PASSWORD=… -- node <abs-path>/mcp-server/index.js`

Notes:
- Tools resolve events and people by NAME (fuzzy), not by id — "Marcus",
  "Beer Pong" etc. work directly.
- Kitty settlement math is duplicated from `kittySettlement` in `src/lib/points.js`,
  competition scoring from `matchPointsFor`; keep them in sync if that changes.
- `mcp-server` is excluded from the frontend Docker build context.
- DNS: `boiz-mcp` is a proxied CNAME → `dr-disco.duckdns.org`, same as the
  other boiz records.

## Commands

- `npm install` then `npm run dev` for local dev
- `npm run build` to verify production bundle compiles
- `npm run generate-pwa-assets` if `public/pwa-icon.svg` changes
- `gh pr create --title "..." --body "$(cat <<'EOF' ... EOF)"` for PRs (see existing for format)
- `gh pr merge --squash --delete-branch --auto` to enable auto-merge

## Hard rules

- **Never** push directly to `master` for code changes. Open a PR and auto-merge instead. (Tiny chore commits like config tweaks are OK direct.)
- **Never** skip git hooks (`--no-verify`) or signing flags unless explicitly told.
- **Never** modify `.env` files on the SMB share from the GitHub Action — you don't have access. Mention in the PR description if a manual `.env` change on the HTPC is required.
- Pre-existing migration files are **immutable** — write a new one to alter the schema, never edit a past migration.
- A new game or page gets its own file in `src/games/` or `src/views/` and is registered in `App.jsx` with `lazyView()`; don't grow `App.jsx` again. No imports from `App.jsx`, no import cycles.
