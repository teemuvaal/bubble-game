FROM python:3.13-slim

WORKDIR /app

ENV HOST=0.0.0.0
ENV PORT=8000
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/*

COPY index.html styles.css engine.js game.js records.js profile.js verify.js server.py README.md manifest.webmanifest sw.js ./
COPY assets ./assets

RUN mkdir -p /app/data \
  && useradd --system --uid 10001 --gid users buggle \
  && chown -R buggle:users /app

USER buggle

EXPOSE 8000
VOLUME ["/app/data"]

CMD ["python", "server.py"]
