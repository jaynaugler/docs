# Docs

A collection of markdown files to help myself and others, built with [Zensical](https://zensical.org).

## Writing docs

1. Add a `.md` file under a topic folder in `docs/` (use lowercase-kebab-case names, no spaces).
2. Add it to `nav` in `zensical.toml` (or omit `nav` to auto-generate from the folder tree).
3. Preview locally: `docker compose up --build`, then open <http://localhost:3000>.
4. Push to `main`; Coolify rebuilds and redeploys.
