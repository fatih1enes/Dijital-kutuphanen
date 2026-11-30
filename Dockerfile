FROM python:3.12-slim

LABEL org.opencontainers.image.title="Dijital Kütüphane" \
      org.opencontainers.image.description="Local-first, AI-powered personal digital library and research workspace" \
      org.opencontainers.image.licenses="MIT"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8000 \
    AUTO_OPEN_BROWSER=False

WORKDIR /app

# Install system dependencies (Poppler for PDF rendering, Tesseract for Turkish/English OCR, curl for healthcheck)
RUN apt-get update && apt-get install -y --no-install-recommends \
    poppler-utils \
    tesseract-ocr \
    tesseract-ocr-tur \
    tesseract-ocr-eng \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application source explicitly to prevent sensitive local data leakage
COPY main.py ./
COPY app/ ./app/
COPY static/ ./static/
COPY templates/ ./templates/

# Ensure persistent data directory exists and run as non-root user
RUN mkdir -p /app/veriler \
    && groupadd -g 1000 appuser \
    && useradd -u 1000 -g appuser -d /app -s /bin/sh appuser \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 8000

# Container healthcheck using the /health endpoint
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:${PORT:-8000}/health || exit 1

CMD ["python", "main.py"]
