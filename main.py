import os
import sys
import anthropic
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

app = FastAPI(title="Lora Email Agent")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL = "claude-sonnet-4-6"
SENDER = "Bill Newman, CEO, Lora AI"

LORA_CONTEXT = """
Lora AI builds AI agents that execute pricing strategy for SKU-intensive distributors.
At our first $500M customer (a food distributor), Lora improved gross profit from ~6%
to ~8% within scoped categories, increased weekly price updates from ~400 to ~2,000 SKUs,
and reduced pricing time from 10+ hours to ~1 hour. The founders are Bill Newman (CEO)
and Eshan Tarneja (CTO), two technical founders at Harvard Business School with backgrounds
in industrial operations, McKinsey, and data science. We target distributors in food,
oil & gas, construction, and similar SKU-intensive industries. Early contracts range
from $60-120K ARR.
"""

RESEARCH_SYSTEM = f"""
{LORA_CONTEXT}

You are researching a prospect for a personalized cold outreach email from Lora AI.
Use the web_search tool to find:
1. The person's current title, role, and tenure at their company
2. The company's distribution category, estimated revenue scale, and SKU complexity
3. Any public signals of margin pressure, pricing challenges, or growth initiatives
4. Recent news (funding rounds, new leadership, ERP migrations, expansion)
5. Anything that suggests why Lora's pricing automation would resonate with this person

Search up to 5 times. When you have enough context to write a specific, warm email,
stop and return a structured research summary. Be concise.
"""

EMAIL_SYSTEM = f"""
{LORA_CONTEXT}

You write warm, concise cold outreach emails for B2B sales. Your emails:
- Open with a genuine, specific observation about the person or their company — never
  "I hope this email finds you well" or any generic opener
- Reference the prospect's specific industry/scale to show relevance
- Include exactly one concrete Lora proof point naturally woven in (e.g., the gross
  profit improvement from ~6% to ~8%, or scaling from 400 to 2,000 SKU updates/week)
- Are 150-200 words max, flowing prose — no bullet points, no headers
- End with a single, low-friction ask: a short call
- Sound like they come from a real founder, not a marketing department
- Format: subject line on the first line (no "Subject:" prefix), then a blank line,
  then the email body
"""


def gather_prospect_info(client: anthropic.Anthropic, first: str, last: str, company: str) -> str:
    tools = [{"type": "web_search_20250305", "name": "web_search"}]
    messages = [
        {"role": "user", "content": f"Research this prospect: {first} {last}, {company}"}
    ]

    turn_count = 0
    while turn_count < 8:
        response = client.messages.create(
            model=MODEL,
            max_tokens=4096,
            system=RESEARCH_SYSTEM,
            tools=tools,
            messages=messages,
        )

        messages.append({"role": "assistant", "content": response.content})

        if response.stop_reason == "end_turn":
            for block in response.content:
                if hasattr(block, "text"):
                    return block.text
            return ""

        if response.stop_reason == "tool_use":
            tool_results = [
                {"type": "tool_result", "tool_use_id": block.id, "content": ""}
                for block in response.content
                if block.type == "tool_use"
            ]
            messages.append({"role": "user", "content": tool_results})

        turn_count += 1

    return ""


def draft_email(
    client: anthropic.Anthropic,
    first: str,
    last: str,
    company: str,
    research_summary: str,
    sender: str,
) -> str:
    user_prompt = f"""
Here is research on the prospect:

{research_summary}

---

Draft a personalized cold outreach email from {sender} to {first} {last} at {company}.

The goal is to get a 20-minute introductory call to explore whether Lora AI can
improve their pricing operations. Match tone and specifics to what you learned
about this person.

Sign the email with:
{sender}
"""

    response = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        system=EMAIL_SYSTEM,
        messages=[{"role": "user", "content": user_prompt}],
    )

    return response.content[0].text


class ProspectRequest(BaseModel):
    first_name: str
    last_name: str
    company: str


@app.get("/")
def health_check():
    return {"status": "ok"}


@app.post("/generate-email")
def generate_email(req: ProspectRequest):
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="ANTHROPIC_API_KEY not set")

    client = anthropic.Anthropic(api_key=api_key)

    research = gather_prospect_info(client, req.first_name, req.last_name, req.company)
    email_draft = draft_email(client, req.first_name, req.last_name, req.company, research, SENDER)

    lines = email_draft.strip().split("\n")
    subject = lines[0].replace("Subject:", "").strip()
    body = "\n".join(lines[2:]).strip()

    return {"subject": subject, "body": body, "research_summary": research}
