# Shelfie

Social feed for what you're playing, reading and watching. Flask + SQLAlchemy + vanilla JS.

## Run locally
    pip install -r requirements.txt
    python seed.py        # sample users: alice, bob, carol, dave (password: password123)
    python app.py

## Deploy (Render, free tier)
1. Push this folder to GitHub.
2. Render: New > PostgreSQL (free), copy its Internal Database URL.
3. Render: New > Web Service from the repo. Build: `pip install -r requirements.txt`. Start: `gunicorn app:app`.
4. Environment variables: `DATABASE_URL` = the Postgres URL, `SECRET_KEY` = any long random string.
5. Open the Render Shell once and run `python seed.py` to load demo data.

The app reads DATABASE_URL, so a hosted Postgres survives restarts. Without it, it falls back to local SQLite.
