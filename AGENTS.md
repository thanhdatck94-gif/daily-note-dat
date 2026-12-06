# Repository Guidelines

## Project Structure

Daily Note Pro is a Vietnamese-language notes and task tracker built on Cloudflare Workers and D1 (SQLite).

- `src/worker.js` contains the Worker entry point, API routes, and database access.
- `public/` contains the static frontend. Edit `index.html` for markup, `styles.css` for layout and theme, and `app.js` for browser behavior and API calls.
- `migrations/` contains numbered D1 schema changes. Add new changes in the next numbered SQL file so existing databases can upgrade in order.
- `wrangler.toml` configures the Worker and its `DB` and `ASSETS` bindings.

## Development Commands

Run these commands from the repository root.

- `npm install` installs Wrangler and its dependencies.
- `npm run db:migrate:local` applies migrations to the local D1 database.
- `npm run dev` starts the Worker and serves the static frontend locally. Open the URL printed by Wrangler.
- `npm run deploy` publishes the Worker and assets. `npm run db:migrate:remote` applies migrations to the configured Cloudflare D1 database. Use these for an intended deployment.

## Coding Style

Use two-space indentation. Follow the existing JavaScript style with single quotes, semicolons, `camelCase` functions and variables, and `UPPER_SNAKE_CASE` constants. Use `kebab-case` for CSS classes and reuse the custom properties in `public/styles.css`. Preserve Vietnamese UI copy and save files as UTF-8.

## Testing

The repository has no automated test suite or coverage target. Use `node --check public/app.js` and `node --input-type=module --check < src/worker.js` (in a shell that supports input redirection) for syntax checks. Run the app against local D1 and exercise the affected flows in the browser. For changes to task storage, verify creation, editing, and persistence after reload. For schema changes, check both a fresh database and an upgrade from the previous migration.

## Commits and Pull Requests

Use concise, imperative commit subjects like `Auto-initialize D1 tasks table on first request`. In pull requests, summarize the change and list the checks you ran. Link related issues when available, flag migration or deployment steps, and include screenshots for visible UI changes.

After verifying a requested change, commit the files related to that task and push the current branch to its upstream on `origin`. Report the commit hash and whether the push succeeded.
