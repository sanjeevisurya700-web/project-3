# DataClean – Data Cleaning & Processing Platform

Upload a CSV/Excel file → see a profile of it → build a list of cleaning steps with a live preview → download the cleaned CSV or Excel file.

```
React (Vite)  ──/api──▶  Node + Express  ──stdin/stdout JSON──▶  Python + pandas (engine/engine.py)
                              │
                              └──▶ PostgreSQL (users, uploads, saved/exported pipelines)
```

The original upload is never modified. A cleaning "pipeline" is an ordered list of steps (JSON) that the engine replays on the original file for every preview and export, so steps can be reordered, edited or removed freely, and each saved/exported pipeline is kept in history.

## Features

| Feature | Where |
|---|---|
| Upload CSV / Excel (.xlsx, .xls), 50 MB limit | Files page (drag & drop) |
| Profiling: rows, columns, types, empty cells, uniques, min/max/mean, "looks like a number/date" hints | Original / Cleaned profile tabs |
| Missing values: counts per column, drop rows or fill (mean, median, mode, fixed value, previous/next row) | Profile + *Drop rows…* / *Fill empty cells* steps |
| Duplicates: counted in profile; remove by all columns or chosen columns, keep first/last/none | *Remove duplicates* step |
| Filtering: equals, comparisons, contains, starts/ends with, one-of, is empty; AND / OR | *Filter rows* step |
| Transformation: convert to integer/decimal/text/date/boolean (strips `$ , %`), trim / case / strip special chars, re-format dates, drop & rename columns | *Convert*, *Format*, *Drop*, *Rename* steps |
| Preview with pagination, empty cells highlighted, per-step "rows before → after" | Cleaned data tab |
| Export CSV / Excel | Download buttons |
| Accounts (JWT), per-user files, history of saved and exported pipelines | Sign-in, History tab |

## Run it

Requirements: Node 18+, Python 3.10+ (3.13 recommended for prebuilt pandas wheels), PostgreSQL 14+.

```bash
# 1. database (or use any Postgres and edit DATABASE_URL)
docker compose up -d

# 2. python engine
cd engine
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt      # Windows;  Linux/macOS: .venv/bin/pip

# 3. backend
cd ../backend
cp .env.example .env      # set JWT_SECRET; set PYTHON_BIN to the venv's python, e.g. ../engine/.venv/Scripts/python.exe
npm install
npm run dev               # http://localhost:4000, creates tables on start

# 4. frontend
cd ../frontend
npm install
npm run dev               # http://localhost:5173
```

## Layout

```
engine/engine.py           pandas: load, profile, apply steps, export
backend/src/index.js       Express app + error handling
backend/src/auth.js        register / login / JWT middleware
backend/src/files.js       upload, preview, save pipeline, export, history
backend/src/engine.js      spawns the Python engine
database/schema.sql        users, files, cleaning_operations
frontend/src/components/   Auth, Files, Workspace, StepBuilder, Profile, DataTable
```

## Known limits / next steps

- Each preview re-reads the original file; fine for tens of thousands of rows. For big files cache the parsed frame (e.g. Parquet) after upload.
- Excel: only the first sheet is read.
- No outlier detection, regex replace, or column-math steps yet — each is one more function in `OPS` in `engine.py` plus a form in `StepBuilder.jsx`.
- Add rate limiting and a virus scan before exposing uploads publicly.

## Deploy: Supabase + Render + Netlify

Uploaded files are stored in Postgres (`files.content`), so nothing depends on the host's disk.

1. **Supabase** – create a project. *Project Settings → Database → Connection string → Session pooler*, copy the URI and put your DB password in it. Tables are created automatically on the API's first start.
2. **Render** – push this repo to GitHub, then *New → Blueprint* (reads `render.yaml`) or *New → Web Service* with runtime Docker and the root `Dockerfile`. Set `DATABASE_URL` (Supabase URI). Leave `CORS_ORIGIN` blank for now.
3. **Netlify** – import the same repo (`frontend/netlify.toml` sets the build). Add env var `VITE_API_URL` = your Render URL, e.g. `https://dataclean-api.onrender.com` (no trailing slash). Deploy.
4. Back on Render, set `CORS_ORIGIN` to your Netlify URL and redeploy.

Notes: Render's free tier sleeps after ~15 min idle (first request takes ~30 s) and has 512 MB RAM, so keep `MAX_UPLOAD_MB` modest. Free Supabase DB storage is 500 MB, which also bounds total uploads.
