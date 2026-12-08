# Game Gears

Game connection scanner. Flask API (Render) + React/Bootstrap frontend with a serverless proxy (Vercel).

## How the key stays safe

Visitors never see or type an API key. The browser calls `/api/*` on the Vercel site. A Vercel serverless function (`frontend/api/[...path].js`) adds the secret key and forwards the request to the Render backend. The key lives only in server environment variables.

## Structure

- `backend/` Flask API
- `frontend/` Static React site and the Vercel proxy function
- `render.yaml` Render blueprint

## Environment variables

Render (backend):
- `GAMEGEARS_API_KEYS` long random secret
- `PYTHON_VERSION` 3.12.7

Vercel (frontend, Project Settings > Environment Variables):
- `BACKEND_URL` the Render URL, no trailing slash
- `GAMEGEARS_API_KEY` the same secret as above

Redeploy Vercel after adding variables.

## Security

- Backend rejects every request without the key (except `/api/health`), constant-time compare
- Proxy only allows five fixed routes and methods, 4 KB body limit, 55 s timeout
- Per-visitor rate limit on the backend, using the real client IP passed by the proxy
- Strict input validation, CSP, HSTS, no-sniff, frame denial
