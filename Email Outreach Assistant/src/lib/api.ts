const BACKEND_URL = "https://lora-email-agent-907327100569.us-central1.run.app";

export interface OutreachRequest {
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  username: string;
}

export interface FeedbackRequest {
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  username: string;
  currentDraft: string;
  feedback: string;
}

export interface DraftResponse {
  draft: string;
}

export interface CompanyContext {
  company_name: string;
  sender: string;
  description: string;
  outreach_instructions: string;
}

export async function generateDraft(data: OutreachRequest): Promise<DraftResponse> {
  const res = await fetch(`${BACKEND_URL}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail || "Failed to generate draft");
  }
  return res.json();
}

export async function submitFeedback(data: FeedbackRequest): Promise<DraftResponse> {
  const res = await fetch(`${BACKEND_URL}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("Failed to submit feedback");
  return res.json();
}

export async function getContext(username: string): Promise<CompanyContext> {
  const res = await fetch(`${BACKEND_URL}/context?username=${encodeURIComponent(username)}`);
  if (!res.ok) throw new Error("Failed to load context");
  return res.json();
}

export async function updateContext(username: string, context: Partial<CompanyContext>): Promise<CompanyContext> {
  const res = await fetch(`${BACKEND_URL}/context`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, ...context }),
  });
  if (!res.ok) throw new Error("Failed to update context");
  return res.json();
}

export async function importContext(username: string, rawInput: string): Promise<CompanyContext> {
  const res = await fetch(`${BACKEND_URL}/context/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, raw_input: rawInput }),
  });
  if (!res.ok) throw new Error("Failed to import context");
  return res.json();
}
