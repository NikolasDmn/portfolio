# portfolio

TUI-style portfolio site. Rust/Axum backend, vanilla JS frontend, no build step for the frontend.

## Run

```sh
GITHUB_TOKEN=ghp_xxx cargo run
# listens on 127.0.0.1:8080 by default; override with BIND=0.0.0.0:8080
```

`GITHUB_TOKEN` is a personal access token (classic, no scopes needed for public
pinned repos, or fine-grained with public repo read). The `/repos` page shows
the pinned repositories of the token's account, cached server-side for 10 min.
Without a token the page shows an error but the rest of the site works.

## Editing content

- **Profile** — edit `content/profile.toml` (name, about paragraphs, facts,
  links), refresh. Read on every request, no rebuild or restart needed. Every
  `[facts]` key becomes a row on the about page; every `[links]` key becomes a
  contact row and a `curl <key>` shell target.
- **Experience** — edit `content/experience.toml`, refresh. Same deal.
- **Repos** — pin/unpin repositories on your GitHub profile; shows up within
  10 minutes (cache TTL).

## Layout

- `src/main.rs` — the whole server: static files + `/api/experience` + `/api/repos`
- `content/experience.toml` — experience entries
- `static/` — HTML/CSS/JS, served as-is

## Docker

```sh
echo 'GITHUB_TOKEN=ghp_xxx' > .env
docker compose up -d --build     # http://localhost:8080
```

`content/` is bind-mounted read-only, so editing the TOML files on the host
still takes effect on refresh — no rebuild. Changing `static/` or Rust code
needs `docker compose up -d --build`.

## Deploy

`cargo build --release`, copy the binary plus `content/` and `static/` to
`/opt/portfolio` on the VPS (paths are relative to the working directory).
`deploy/portfolio.service` is a ready systemd unit — install steps are in its
header comment; the GitHub token lives in `/etc/portfolio/env` (chmod 600).

Behind Caddy it's two lines (TLS automatic):

```
example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Security headers, compression, and TLS are the reverse proxy's job — the app
deliberately doesn't handle them.
