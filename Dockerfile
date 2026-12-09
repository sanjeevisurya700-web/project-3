# Backend image for Render: Node (API) + Python/pandas (data engine)
FROM node:20-slim

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY engine/requirements.txt engine/requirements.txt
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r engine/requirements.txt

COPY backend/package*.json backend/
RUN cd backend && npm ci --omit=dev

COPY backend/src backend/src
COPY engine/engine.py engine/engine.py
COPY database database

ENV NODE_ENV=production PYTHON_BIN=/opt/venv/bin/python
WORKDIR /app/backend
CMD ["node", "src/index.js"]
