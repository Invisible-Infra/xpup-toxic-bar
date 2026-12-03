# Local-only worker from identical synthetic fixtures and command processor as VPS.
# Never connect to lab_net; do not silently replace runsc with runc.
FROM debian:13-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 sqlite3 iproute2 procps \
 && rm -rf /var/lib/apt/lists/*
COPY docs/lessons/L08-RCE-fixtures.json /tmp/xpup-rce-fixtures.json
COPY deploy/rce-worker/seed.py /tmp/xpup-rce-seed.py
RUN python3 /tmp/xpup-rce-seed.py \
 && rm /tmp/xpup-rce-fixtures.json /tmp/xpup-rce-seed.py \
 && install -d -o 65532 -g 33 -m 2750 /exchange/in \
 && install -d -o 33 -g 0 -m 2750 /exchange/out
COPY deploy/rce-worker/bridge.py /usr/local/lib/xpup-rce-bridge.py
RUN chmod 0555 /usr/local/lib/xpup-rce-bridge.py
USER 33:33
WORKDIR /srv/toxic-bar
ENV HOME=/tmp PYTHONDONTWRITEBYTECODE=1
CMD ["python3", "/usr/local/lib/xpup-rce-bridge.py"]
