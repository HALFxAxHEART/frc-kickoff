# Geometry worker: reads STEP files from a shared queue directory, answers with JSON. No network, no ports.
# python:3.11-slim-bookworm pinned by digest (resolved 2026-12-16); update the digest on purpose, not by accident.
FROM python:3.11-slim-bookworm@sha256:ef56ae98435cc40d8a27020b0b32a9941515acd5840f0fba34858bb34dd362d1

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 \
    MPLCONFIGDIR=/tmp/mpl \
    HOME=/tmp \
    GEOMETRY_QUEUE_DIR=/data/cnc/queue

# libgl1 + libexpat1: the only shared libraries the OCP wheel needs that slim doesn't ship
# (found with ldd on the OCP extension modules). Nothing else is installed.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libexpat1 \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 10001 geometry \
 && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin geometry

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes -r requirements.txt

COPY cnc_geometry ./cnc_geometry
COPY selftest ./selftest
ARG ANALYZER_BUILD=dev
ENV ANALYZER_BUILD=${ANALYZER_BUILD}
RUN python -m compileall -q cnc_geometry \
 && mkdir -p /data/cnc/queue \
 && chown -R 10001:10001 /data/cnc

USER 10001:10001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["python", "-m", "cnc_geometry.healthcheck"]
CMD ["python", "-m", "cnc_geometry.worker"]
