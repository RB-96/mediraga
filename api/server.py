import os
import smtplib
from pathlib import Path
from email.message import EmailMessage
from email.utils import formataddr, parseaddr
from html import escape
from fastapi import FastAPI, Depends, HTTPException
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from fastapi_clerk_auth import ClerkConfig, ClerkHTTPBearer, HTTPAuthorizationCredentials
from openai import OpenAI

app = FastAPI()

# Add CORS middleware (allows frontend to call backend)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Clerk authentication setup
clerk_jwks_url = os.getenv("CLERK_JWKS_URL")
if not clerk_jwks_url:
    raise RuntimeError("Missing required environment variable: CLERK_JWKS_URL")

clerk_config = ClerkConfig(jwks_url=clerk_jwks_url)
clerk_guard = ClerkHTTPBearer(clerk_config)

class Visit(BaseModel):
    patient_name: str
    patient_email: str
    date_of_visit: str
    notes: str

class PatientEmail(BaseModel):
    patient_name: str
    patient_email: str
    date_of_visit: str
    email_body: str

system_prompt = """
You are provided with notes written by a doctor from a patient's visit.
Your job is to summarize the visit for the doctor and provide an email.
Reply with exactly three sections with the headings:
### Summary of visit for the doctor's records
### Next steps for the doctor
### Draft of email to patient in patient-friendly language
"""

def user_prompt_for(visit: Visit) -> str:
    return f"""Create the summary, next steps and draft email for:
Patient Name: {visit.patient_name}
Patient Email: {visit.patient_email}
Date of Visit: {visit.date_of_visit}
Notes:
{visit.notes}"""

def valid_email(address: str) -> bool:
    parsed = parseaddr(address)[1]
    return bool(parsed and "@" in parsed and "." in parsed.rsplit("@", 1)[-1])

def smtp_settings() -> dict[str, str | int | bool]:
    host = os.getenv("SMTP_HOST")
    username = os.getenv("SMTP_USERNAME")
    password = os.getenv("SMTP_PASSWORD")
    from_email = os.getenv("SMTP_FROM_EMAIL") or username

    if not host or not from_email:
        raise HTTPException(
            status_code=503,
            detail="Email sending is not configured. Set SMTP_HOST and SMTP_FROM_EMAIL.",
        )

    port = int(os.getenv("SMTP_PORT", "587"))
    use_tls = os.getenv("SMTP_USE_TLS", "true").lower() not in {"0", "false", "no"}

    return {
        "host": host,
        "port": port,
        "username": username or "",
        "password": password or "",
        "from_email": from_email,
        "from_name": os.getenv("SMTP_FROM_NAME", "MediRaga"),
        "reply_to": os.getenv("SMTP_REPLY_TO", ""),
        "use_tls": use_tls,
    }

def render_email_body_html(email_body: str) -> str:
    blocks = [block.strip() for block in email_body.strip().split("\n\n") if block.strip()]
    if not blocks:
        return ""

    return "".join(
        f"<p style=\"margin:0 0 16px;color:#334155;font-size:15px;line-height:1.7;\">"
        f"{escape(block).replace(chr(10), '<br>')}</p>"
        for block in blocks
    )

def branded_email_html(patient_email: PatientEmail) -> str:
    logo_url = os.getenv("MEDIRAGA_LOGO_URL", "").strip()
    logo_markup = (
        f"<img src=\"{escape(logo_url)}\" alt=\"MediRaga\" width=\"48\" height=\"48\" "
        "style=\"display:block;border:0;border-radius:12px;\">"
        if logo_url
        else (
            "<div style=\"width:48px;height:48px;border-radius:12px;background:#0f766e;"
            "color:#ffffff;font-weight:700;font-size:15px;line-height:48px;text-align:center;\">MR</div>"
        )
    )

    body_html = render_email_body_html(patient_email.email_body)
    patient_name = escape(patient_email.patient_name)
    date_of_visit = escape(patient_email.date_of_visit)

    return f"""<!doctype html>
<html>
  <body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
            <tr>
              <td style="padding:28px 30px 20px;border-bottom:1px solid #e2e8f0;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="padding-right:14px;">{logo_markup}</td>
                    <td>
                      <div style="font-size:22px;line-height:1.2;font-weight:700;color:#0f172a;">MediRaga</div>
                      <div style="font-size:12px;line-height:1.5;font-weight:700;letter-spacing:0;text-transform:uppercase;color:#0f766e;">Consultation Service</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 30px 8px;">
                <h1 style="margin:0 0 8px;color:#0f172a;font-size:24px;line-height:1.3;">Consultation Summary</h1>
                <p style="margin:0;color:#64748b;font-size:14px;line-height:1.6;">Patient: {patient_name} &nbsp;|&nbsp; Visit date: {date_of_visit}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 30px 18px;">
                {body_html}
              </td>
            </tr>
            <tr>
              <td style="background:#f1f5f9;padding:18px 30px;color:#64748b;font-size:12px;line-height:1.6;">
                This message was prepared after your consultation. For urgent symptoms or medical emergencies, contact your healthcare provider or local emergency services.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>"""

def branded_email_text(patient_email: PatientEmail) -> str:
    return f"""MediRaga
Consultation Summary

Patient: {patient_email.patient_name}
Visit date: {patient_email.date_of_visit}

{patient_email.email_body.strip()}

This message was prepared after your consultation. For urgent symptoms or medical emergencies, contact your healthcare provider or local emergency services.
"""

def send_patient_email(patient_email: PatientEmail) -> None:
    if not valid_email(patient_email.patient_email):
        raise HTTPException(status_code=422, detail="Enter a valid patient email address.")

    settings = smtp_settings()
    message = EmailMessage()
    message["Subject"] = f"MediRaga consultation summary for {patient_email.patient_name}"
    message["From"] = formataddr((str(settings["from_name"]), str(settings["from_email"])))
    message["To"] = patient_email.patient_email
    if settings["reply_to"]:
        message["Reply-To"] = str(settings["reply_to"])

    message.set_content(branded_email_text(patient_email))
    message.add_alternative(branded_email_html(patient_email), subtype="html")

    try:
        with smtplib.SMTP(str(settings["host"]), int(settings["port"]), timeout=20) as server:
            if settings["use_tls"]:
                server.starttls()
            if settings["username"] and settings["password"]:
                server.login(str(settings["username"]), str(settings["password"]))
            server.send_message(message)
    except smtplib.SMTPException as exc:
        raise HTTPException(status_code=502, detail="Email provider rejected the message.") from exc
    except OSError as exc:
        raise HTTPException(status_code=502, detail="Email provider is unreachable.") from exc

@app.post("/api/consultation")
def consultation_summary(
    visit: Visit,
    creds: HTTPAuthorizationCredentials = Depends(clerk_guard),
):
    user_id = creds.decoded["sub"]
    client = OpenAI()

    user_prompt = user_prompt_for(visit)
    prompt = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]

    stream = client.chat.completions.create(
        model="gpt-5-nano",
        messages=prompt,
        stream=True,
    )

    def event_stream():
        for chunk in stream:
            text = chunk.choices[0].delta.content
            if text:
                lines = text.split("\n")
                for line in lines[:-1]:
                    yield f"data: {line}\n\n"
                    yield "data:  \n"
                yield f"data: {lines[-1]}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")

@app.post("/api/send-email")
def send_consultation_email(
    patient_email: PatientEmail,
    creds: HTTPAuthorizationCredentials = Depends(clerk_guard),
):
    user_id = creds.decoded["sub"]
    send_patient_email(patient_email)
    return {"status": "sent", "patient_email": patient_email.patient_email}

@app.get("/health")
def health_check():
    """Health check endpoint (used for local Docker; Lambda does not invoke it)"""
    return {"status": "healthy"}

# Serve static files (our Next.js export) - MUST BE LAST!
static_path = Path("static")
if static_path.exists():
    @app.get("/")
    async def serve_root():
        return FileResponse(static_path / "index.html")

    app.mount("/", StaticFiles(directory="static", html=True), name="static")
