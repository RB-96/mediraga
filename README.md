# MediRaga Healthcare AI SaaS

MediRaga is a medical consultation assistant that helps doctors curate consultation information, generate patient-friendly communication, and prepare for future patient-uploaded report workflows.

A healthcare application that:

- Takes doctor's consultation notes as input
- Captures patient email addresses for reviewed patient communications
- Generates professional summaries for medical records
- Creates actionable next steps for the doctor
- Drafts patient-friendly email communications
- Sends MediRaga-branded consultation emails after doctor review
- Uses structured forms with date pickers
- Streams AI-generated content in real time

## Getting Started

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

Open http://localhost:3000 with your browser.

The main page is in `pages/index.tsx`. The protected consultation tool is in `pages/product.tsx`, and the Python API entrypoint is in `api/index.py`.

## Email Sending Configuration

The send-email endpoint uses SMTP settings from environment variables:

```bash
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USE_TLS=true
SMTP_USERNAME=your-smtp-username
SMTP_PASSWORD=your-smtp-password
SMTP_FROM_EMAIL=no-reply@example.com
SMTP_FROM_NAME=MediRaga
SMTP_REPLY_TO=clinic@example.com
MEDIRAGA_LOGO_URL=https://your-domain.com/mediraga-logo.svg
```

`MEDIRAGA_LOGO_URL` is optional. If it is not configured, the email template falls back to a text-based MediRaga logo mark so the message still looks branded when image loading is blocked.

For Gmail SMTP with `amberme1996@gmail.com`, use a Google App Password instead of your normal Gmail password:

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USE_TLS=true
SMTP_USERNAME=amberme1996@gmail.com
SMTP_PASSWORD=your-google-app-password
SMTP_FROM_EMAIL=amberme1996@gmail.com
SMTP_FROM_NAME=MediRaga
SMTP_REPLY_TO=amberme1996@gmail.com
```

## Docker Configuration

Do not bake private values such as `SMTP_PASSWORD`, `OPENAI_API_KEY`, or `CLERK_JWKS_URL` into the Docker image. Build-time values become part of the image build history, so secrets should be supplied when the container starts.

Build the image with only the public Clerk browser key:

```bash
docker build `
  --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_your_clerk_key `
  -t mediraga .
```

Run the container with runtime environment variables:

```bash
docker run --rm -p 8000:8000 `
  -e OPENAI_API_KEY=your-openai-api-key `
  -e CLERK_JWKS_URL=your-clerk-jwks-url `
  -e SMTP_HOST=smtp.gmail.com `
  -e SMTP_PORT=587 `
  -e SMTP_USE_TLS=true `
  -e SMTP_USERNAME=amberme1996@gmail.com `
  -e SMTP_PASSWORD=your-google-app-password `
  -e SMTP_FROM_EMAIL=amberme1996@gmail.com `
  -e SMTP_FROM_NAME=MediRaga `
  -e SMTP_REPLY_TO=amberme1996@gmail.com `
  mediraga
```

For local testing, you can also put those runtime values in an env file that is not committed:

```bash
docker run --rm -p 8000:8000 --env-file .env.local mediraga
```

## AWS Lambda and ECR Deployment

This project is packaged as a Docker image for AWS Lambda. The Docker image contains:

- The exported Next.js frontend served as static files by FastAPI
- The FastAPI backend from `api/server.py`
- The AWS Lambda Web Adapter extension so Lambda can invoke the FastAPI web server

AWS is used in two parts:

- **Amazon ECR** stores the built Docker image.
- **AWS Lambda** runs that image and injects runtime environment variables such as OpenAI, Clerk, and SMTP settings.

Create an ECR repository once:

```bash
aws ecr create-repository `
  --repository-name mediraga `
  --region ap-south-1
```

Authenticate Docker with ECR:

```bash
aws ecr get-login-password --region ap-south-1 `
  | docker login --username AWS --password-stdin <aws-account-id>.dkr.ecr.ap-south-1.amazonaws.com
```

Build, tag, and push the image:

```bash
docker build `
  --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_your_clerk_key `
  -t mediraga .

docker tag mediraga:latest <aws-account-id>.dkr.ecr.ap-south-1.amazonaws.com/mediraga:latest

docker push <aws-account-id>.dkr.ecr.ap-south-1.amazonaws.com/mediraga:latest
```

When creating or updating the Lambda function, choose **Container image** as the package type and use:

```bash
<aws-account-id>.dkr.ecr.ap-south-1.amazonaws.com/mediraga:latest
```

Set Lambda environment variables under:

```text
AWS Lambda -> Function -> Configuration -> Environment variables
```

Required runtime variables:

```bash
OPENAI_API_KEY=your-openai-api-key
CLERK_JWKS_URL=your-clerk-jwks-url
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USE_TLS=true
SMTP_USERNAME=amberme1996@gmail.com
SMTP_PASSWORD=your-google-app-password
SMTP_FROM_EMAIL=amberme1996@gmail.com
SMTP_FROM_NAME=MediRaga
SMTP_REPLY_TO=amberme1996@gmail.com
```

Optional runtime variable:

```bash
MEDIRAGA_LOGO_URL=https://your-domain.com/mediraga-logo.svg
```

Keep private values out of the Dockerfile and out of `docker build --build-arg`. Only `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is passed at build time because the static frontend needs that public browser key during `next build`.
