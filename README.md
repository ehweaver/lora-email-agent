# Lora Email Agent

FastAPI backend that researches a distributor prospect and drafts a personalized cold outreach email. Built for Lora AI.

## Endpoint

**POST /generate-email**

```json
// Request
{ "first_name": "Jane", "last_name": "Smith", "company": "Acme Distribution" }

// Response
{
  "subject": "Pricing execution at scale — Acme",
  "body": "Jane,\n\n...",
  "research_summary": "Jane Smith is VP of Operations at..."
}
```

## Run Locally

```bash
cp .env.example .env
# add your ANTHROPIC_API_KEY to .env

pip install -r requirements.txt
uvicorn main:app --reload
```

API available at `http://localhost:8000`. Docs at `http://localhost:8000/docs`.

## Deploy on Railway

1. Push this repo to GitHub
2. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub repo
3. Add environment variable: `ANTHROPIC_API_KEY=sk-ant-...`
4. Railway will auto-detect and deploy

## Connect to Lovable

In your Lovable frontend, call the deployed URL:

```js
const res = await fetch("https://your-app.railway.app/generate-email", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ first_name, last_name, company }),
});
const { subject, body } = await res.json();
```
