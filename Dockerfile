# =========================
# Stage 1: Build Frontend
# =========================
FROM --platform=linux/amd64 node:22-alpine AS frontend-builder

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci

# Copy frontend source
COPY . .

# Public env variable for Next.js build
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY}

# Build Next.js static export
RUN npm run build

# =========================
# Stage 2: Runtime Container
# =========================
FROM --platform=linux/amd64 python:3.12-slim

WORKDIR /app

# Install minimal OS packages
RUN apt-get update && apt-get install -y \
    curl \
    && rm -rf /var/lib/apt/lists/*

# =========================
# Lambda Web Adapter
# =========================
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:0.9.1 \
    /lambda-adapter \
    /opt/extensions/lambda-adapter

# Lambda adapter settings
ENV PORT=8000
ENV AWS_LWA_INVOKE_MODE=response_stream

# Runtime secrets/config are supplied by docker run, AWS Lambda, or the hosting platform:
# OPENAI_API_KEY, CLERK_JWKS_URL, SMTP_HOST, SMTP_PORT, SMTP_USE_TLS,
# SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL, SMTP_FROM_NAME,
# SMTP_REPLY_TO, MEDIRAGA_LOGO_URL.

# =========================
# Python Dependencies
# =========================
COPY requirements.txt .

RUN pip install --no-cache-dir -r requirements.txt

# =========================
# Backend Code
# =========================
COPY api/server.py ./server.py

# =========================
# Frontend Static Files
# =========================
COPY --from=frontend-builder /app/out ./static

# =========================
# Health Check
# =========================
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1

# =========================
# Expose Port
# =========================
EXPOSE 8000

# =========================
# Start FastAPI
# =========================
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
