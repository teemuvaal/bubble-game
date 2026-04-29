# Buggle Shooter

A calm browser bubble shooter with level progression and shared SQLite highscores.

## Run

```sh
python3 server.py
```

Open `http://127.0.0.1:8000`.

Scores are saved to `data/highscores.sqlite3`. To share the same score board on your local network, run:

```sh
HOST=0.0.0.0 python3 server.py
```

## Docker

Build and run locally:

```sh
docker compose up -d --build
```

The app listens on `127.0.0.1:8000` on the host. Highscores live in the `buggle-data` Docker volume at `/app/data/highscores.sqlite3`.

## VPS With Nginx

The simplest setup is:

1. Point a subdomain, for example `buggle.example.com`, at the VPS.
2. Copy this project to the server.
3. Run `docker compose up -d --build`.
4. Add an nginx site based on `deploy/nginx-buggle-shooter.conf`.
5. Replace `buggle.example.com` with your real domain.
6. Reload nginx.

Example nginx reload:

```sh
sudo nginx -t
sudo systemctl reload nginx
```

If port `8000` is already used by another app, change the left side of the `ports` entry in `docker-compose.yml`, for example `"127.0.0.1:8017:8000"`, and point nginx at `http://127.0.0.1:8017`.
