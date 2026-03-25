import os
import sys
import json
import time
from datetime import datetime, timezone
import anthropic
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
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
DISTILL_THRESHOLD = 20
DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "users")

EMPTY_CONTEXT = {
    "company_name": "",
    "sender": "",
    "description": "",
    "outreach_instructions": "",
}

SEED_CONTEXTS = {
    "billenewman4": {
        "company_name": "Lora AI",
        "sender": "Bill Newman, CEO, Lora AI",
        "description": """Lora AI builds AI agents that execute pricing strategy for SKU-intensive distributors.
At our first $500M customer (a food distributor), Lora improved gross profit from ~6%
to ~8% within scoped categories, increased weekly price updates from ~400 to ~2,000 SKUs,
and reduced pricing time from 10+ hours to ~1 hour. The founders are Bill Newman (CEO)
and Eshan Tarneja (CTO), two technical founders at Harvard Business School with backgrounds
in industrial operations, McKinsey, and data science. We target distributors in food,
oil & gas, construction, and similar SKU-intensive industries. Early contracts range
from $60-120K ARR.""",
        "outreach_instructions": """You write warm, concise cold outreach emails for B2B sales. Your emails:
- Open with a genuine, specific observation about the person or their company — never
  "I hope this email finds you well" or any generic opener
- Reference the prospect's specific industry/scale to show relevance
- Include exactly one concrete proof point naturally woven in
- Are 150-200 words max, flowing prose — no bullet points, no headers
- End with a single, low-friction ask: a short call
- Sound like they come from a real founder, not a marketing department
- Format: subject line on the first line (no "Subject:" prefix), then a blank line,
  then the email body""",
    },
}


# --- Per-user file helpers ---

def _user_dir(username: str) -> str:
    safe = "".join(c for c in username if c.isalnum() or c in "-_.")
    path = os.path.join(DATA_DIR, safe)
    os.makedirs(path, exist_ok=True)
    return path


def _user_file(username: str, filename: str) -> str:
    return os.path.join(_user_dir(username), filename)


# --- Company context ---

def load_context(username: str) -> dict:
    path = _user_file(username, "context.json")
    if not os.path.exists(path):
        return dict(SEED_CONTEXTS.get(username, EMPTY_CONTEXT))
    with open(path, "r") as f:
        return json.load(f)


def save_context(username: str, context: dict):
    path = _user_file(username, "context.json")
    with open(path, "w") as f:
        json.dump(context, f, indent=2)


# --- Feedback (per-user) ---

def load_feedback(username: str) -> list:
    path = _user_file(username, "feedback.json")
    if not os.path.exists(path):
        return []
    with open(path, "r") as f:
        return json.load(f)


def save_feedback(username: str, entry: str) -> list:
    feedback = load_feedback(username)
    feedback.append({
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "feedback": entry,
    })
    path = _user_file(username, "feedback.json")
    with open(path, "w") as f:
        json.dump(feedback, f, indent=2)
    return feedback


def clear_feedback(username: str):
    for fname in ["feedback.json", "style_guide.json"]:
        path = _user_file(username, fname)
        if os.path.exists(path):
            os.remove(path)


# --- Style guide (per-user) ---

def load_style_guide(username: str) -> Optional[str]:
    path = _user_file(username, "style_guide.json")
    if not os.path.exists(path):
        return None
    with open(path, "r") as f:
        return json.load(f).get("style_guide")


def save_style_guide(username: str, guide: str):
    path = _user_file(username, "style_guide.json")
    with open(path, "w") as f:
        json.dump({"style_guide": guide, "updated_at": datetime.now(timezone.utc).isoformat()}, f, indent=2)


def distill_feedback(client: anthropic.Anthropic, username: str, feedback: list) -> str:
    entries_text = "\n".join(
        f"- [{e['timestamp']}] {e['feedback']}" for e in feedback
    )
    response = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        system="You distill user feedback into a concise outreach style guide.",
        messages=[{
            "role": "user",
            "content": f"""Here are chronological feedback entries from a user about their cold outreach email style. Distill them into a concise style guide (a few short paragraphs). Later entries take priority over earlier ones if they conflict. Preserve specific instructions — don't generalize away the details.

{entries_text}""",
        }],
    )
    guide = response.content[0].text
    save_style_guide(username, guide)
    return guide


# --- Dynamic prompt builders ---

def build_research_system(context: dict) -> str:
    return f"""{context['description']}

You are researching a prospect for a personalized cold outreach email from {context['company_name']}.
Use the web_search tool to find:
1. The person's current title, role, and tenure at their company
2. The company's distribution category, estimated revenue scale, and SKU complexity
3. Any public signals of margin pressure, pricing challenges, or growth initiatives
4. Recent news (funding rounds, new leadership, ERP migrations, expansion)
5. Anything that suggests why {context['company_name']}'s offering would resonate with this person

Search up to 5 times. When you have enough context to write a specific, warm email,
stop and return a structured research summary. Be concise."""


def build_email_system(context: dict, feedback: list, style_guide: Optional[str] = None) -> str:
    base = f"""{context['description']}

{context['outreach_instructions']}"""

    if not feedback:
        return base

    if style_guide:
        instructions = style_guide
    else:
        instructions = "\n".join(
            f"{i+1}. {e['feedback']}" for i, e in enumerate(feedback)
        )

    return f"""{base}

--- STANDING INSTRUCTIONS (from user feedback) ---
These are instructions from the user that override or refine the defaults above.
Apply all of them to every email you write:

{instructions}
---"""


# --- Core functions ---

def gather_prospect_info(client: anthropic.Anthropic, context: dict, first: str, last: str, company: str) -> str:
    tools = [{"type": "web_search_20250305", "name": "web_search"}]
    messages = [
        {"role": "user", "content": f"Research this prospect: {first} {last}, {company}"}
    ]
    system = build_research_system(context)

    turn_count = 0
    while turn_count < 8:
        response = client.messages.create(
            model=MODEL,
            max_tokens=4096,
            system=system,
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


def draft_email(client: anthropic.Anthropic, username: str, context: dict, first: str, last: str, company: str, research_summary: str) -> str:
    feedback = load_feedback(username)
    style_guide = None
    if len(feedback) >= DISTILL_THRESHOLD:
        style_guide = load_style_guide(username)
        if not style_guide:
            style_guide = distill_feedback(client, username, feedback)

    system_prompt = build_email_system(context, feedback, style_guide)
    sender = context["sender"]

    research_block = research_summary.strip() if research_summary.strip() else "No detailed research available. Use the company name and any context you can infer."

    user_prompt = f"""
Here is research on the prospect:

{research_block}

---

Draft a personalized cold outreach email from {sender} to {first} {last} at {company}.

The goal is to get a 20-minute introductory call to explore whether {context['company_name']} can
help their operations. Match tone and specifics to what you learned about this person.

IMPORTANT: Always write the email. Even if research is limited, use the company name and industry
to write something specific. Never refuse to write the email or ask for more information.

Sign the email with:
{sender}
"""

    response = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        system=system_prompt,
        messages=[{"role": "user", "content": user_prompt}],
    )
    return response.content[0].text


def refine_draft(client: anthropic.Anthropic, username: str, context: dict, current_draft: str, feedback_text: str) -> str:
    feedback = load_feedback(username)
    style_guide = None
    if len(feedback) >= DISTILL_THRESHOLD:
        style_guide = load_style_guide(username)
        if not style_guide:
            style_guide = distill_feedback(client, username, feedback)

    system_prompt = build_email_system(context, feedback, style_guide)
    sender = context["sender"]

    response = client.messages.create(
        model=MODEL,
        max_tokens=1024,
        system=system_prompt,
        messages=[{
            "role": "user",
            "content": f"""Here is a cold outreach email draft:

{current_draft}

---

The user gave this feedback: "{feedback_text}"

Revise the email to address this feedback. Keep the same general structure and prospect details, but adjust tone, content, or style as requested. Return only the revised email (subject line first, blank line, then body). Sign with:
{sender}""",
        }],
    )
    return response.content[0].text


# --- Request models ---

class GenerateRequest(BaseModel):
    firstName: str
    lastName: str
    company: str
    email: Optional[str] = None
    username: Optional[str] = None


class RefinementRequest(BaseModel):
    firstName: str
    lastName: str
    company: str
    email: Optional[str] = None
    username: Optional[str] = None
    currentDraft: str
    feedback: str


class ContextUpdateRequest(BaseModel):
    username: str
    company_name: Optional[str] = None
    sender: Optional[str] = None
    description: Optional[str] = None
    outreach_instructions: Optional[str] = None


class ContextImportRequest(BaseModel):
    username: str
    raw_input: str


def _get_client() -> anthropic.Anthropic:
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="ANTHROPIC_API_KEY not set")
    return anthropic.Anthropic(api_key=api_key)


def _username(req) -> str:
    return req.username or "default"


# --- Endpoints ---

@app.get("/")
def health_check():
    return {"status": "ok"}


@app.get("/context")
def get_context(username: str = "default"):
    return load_context(username)


@app.put("/context")
def update_context(req: ContextUpdateRequest):
    username = req.username or "default"
    context = load_context(username)
    if req.company_name is not None:
        context["company_name"] = req.company_name
    if req.sender is not None:
        context["sender"] = req.sender
    if req.description is not None:
        context["description"] = req.description
    if req.outreach_instructions is not None:
        context["outreach_instructions"] = req.outreach_instructions
    save_context(username, context)
    return context


@app.post("/context/import")
def import_context(req: ContextImportRequest):
    client = _get_client()
    username = req.username or "default"
    existing = load_context(username)

    response = client.messages.create(
        model=MODEL,
        max_tokens=2048,
        system="""You extract and organize company information for cold outreach.
You will receive raw company information (website copy, about pages, pitch decks, notes, etc.)
and an existing company context. Your job is to update the context with the new information.

Return ONLY valid JSON with exactly these fields:
- company_name: the company's name
- sender: who the emails should be signed by (name, title, company)
- description: a concise but rich description of the company — what they do, key proof points, metrics, target market, founders, differentiators. This is injected into the LLM prompt, so write it as context an AI would use to write personalized outreach.
- outreach_instructions: how emails should be written — tone, length, structure, style rules

IMPORTANT RULES:
- If the new input describes a DIFFERENT company than the existing context, REPLACE the existing context entirely with the new company's information.
- If the new input adds details about the SAME company, merge it — add new proof points, metrics, customer stories, or details while keeping existing useful information.
- If the existing context looks like generic defaults and the new input has real company info, replace the defaults.
- Extract every useful detail: metrics, customer names, revenue figures, proof points, differentiators, founder info, target markets.
- For outreach_instructions: keep the existing style rules unless the new input explicitly changes them.""",
        messages=[{
            "role": "user",
            "content": f"""Here is the existing company context:

{json.dumps(existing, indent=2)}

---

Here is new raw company information to incorporate:

{req.raw_input}""",
        }],
    )

    raw_text = response.content[0].text

    # Extract JSON from response (handle markdown code blocks)
    if "```" in raw_text:
        start = raw_text.find("{")
        end = raw_text.rfind("}") + 1
        raw_text = raw_text[start:end]

    try:
        updated = json.loads(raw_text)
    except json.JSONDecodeError:
        raise HTTPException(status_code=500, detail="LLM returned invalid JSON. Try again.")

    # Validate expected fields exist
    for key in ["company_name", "sender", "description", "outreach_instructions"]:
        if key not in updated:
            updated[key] = existing[key]

    save_context(username, updated)
    return updated


@app.post("/generate")
def generate(req: GenerateRequest):
    client = _get_client()
    username = _username(req)
    context = load_context(username)

    if not context.get("company_name") or not context.get("description"):
        raise HTTPException(status_code=400, detail="Please set up your company context in Settings before generating emails.")

    research = gather_prospect_info(client, context, req.firstName, req.lastName, req.company)

    for attempt in range(3):
        try:
            email_draft = draft_email(client, username, context, req.firstName, req.lastName, req.company, research)
            break
        except anthropic.RateLimitError:
            if attempt < 2:
                time.sleep(30 * (attempt + 1))
            else:
                raise HTTPException(status_code=429, detail="Rate limited. Try again in a minute.")

    return {"draft": email_draft}


@app.post("/feedback")
def add_feedback(req: RefinementRequest):
    username = _username(req)
    context = load_context(username)

    # 1. Store feedback persistently
    save_feedback(username, req.feedback)

    # Auto-distill if threshold crossed
    all_feedback = load_feedback(username)
    if len(all_feedback) >= DISTILL_THRESHOLD:
        client = _get_client()
        distill_feedback(client, username, all_feedback)

    # 2. Refine the current draft
    client = _get_client()
    for attempt in range(3):
        try:
            revised = refine_draft(client, username, context, req.currentDraft, req.feedback)
            break
        except anthropic.RateLimitError:
            if attempt < 2:
                time.sleep(30 * (attempt + 1))
            else:
                raise HTTPException(status_code=429, detail="Rate limited. Try again in a minute.")

    return {"draft": revised}


@app.get("/feedback/list")
def get_feedback(username: str = "default"):
    feedback = load_feedback(username)
    style_guide = load_style_guide(username)
    return {
        "feedback": feedback,
        "total_entries": len(feedback),
        "style_guide": style_guide,
    }


@app.delete("/feedback")
def delete_feedback(username: str = "default"):
    clear_feedback(username)
    return {"status": "cleared"}
