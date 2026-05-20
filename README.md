# SYF Device Tracker — Sync Server

Lightweight cross-device sync server. Deployed on Railway.

## Setup

1. Deploy to Railway (connect this GitHub repo)
2. Set the `SYNC_SECRET` environment variable in Railway dashboard to any long random string
3. Add a Railway Volume mounted at `/data` for persistence across restarts (optional but recommended)
4. In the SYF Device Tracker app → Settings tab → enter your Railway URL and the same sync key

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `SYNC_SECRET` | Yes | Shared secret — same value goes in the app Settings |
| `PORT` | Auto | Set automatically by Railway |

## Endpoints

- `GET /api/ping` — health check, returns `{ok, saved, ts, devices}`
- `GET /api/db/appdata` — pull current state (requires `X-Sync-Key` header)
- `POST /api/db/appdata` — push new state (requires `X-Sync-Key`, only accepted if newer)
- `POST /api/db/appdata/force` — force overwrite (conflict resolution)
