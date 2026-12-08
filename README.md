# Game Gears

Game connection scanner. Flask API (Render) + React/Bootstrap frontend (Vercel).

## Structure

- `backend/` Flask API (`app.py`, `requirements.txt`)
- `frontend/` Static React site (`index.html`, `css/`, `js/`, `vercel.json`)
- `render.yaml` Render blueprint (free tier)

## Deploy

1. Push this folder to GitHub.
2. Render: New > Blueprint > select the repo. After the first deploy, open the service Environment tab:
   - Copy the generated `GAMEGEARS_API_KEYS` value. This is the key you type into the site.
   - Set `ALLOWED_ORIGINS` to your Vercel URL, for example `https://game-gears.vercel.app` (no trailing slash).
3. Edit `frontend/js/config.js` and set `API_URL` to your Render URL, then commit.
4. Vercel: Import the repo, set Root Directory to `frontend`, Framework Preset to Other, then deploy.
5. If your Render URL does not end in `.onrender.com`, update `connect-src` in `frontend/vercel.json`.

## Local run

    cd backend
    pip install -r requirements.txt
    GAMEGEARS_API_KEYS=mykey ALLOWED_ORIGINS=http://localhost:3000 python app.py

Serve `frontend/` with any static server, for example `python -m http.server 3000`, and set `API_URL` to `http://127.0.0.1:5000`. Add `http://127.0.0.1:5000` to `connect-src` only if you test through Vercel headers.

## Security

- API key required on every endpoint except `/api/health`, compared in constant time
- Failed-key lockout and per-IP rate limit
- CORS locked to your frontend origin
- Strict input validation, 4 KB request limit
- CSP, HSTS, no-sniff, frame denial on both sides
- Key kept in `sessionStorage` only, never in the repo
