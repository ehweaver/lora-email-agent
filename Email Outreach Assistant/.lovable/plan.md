

## Outreach Agent Frontend

A clean, single-page app for generating and refining outreach emails via an AI agent.

### Flow
1. **Input Form** — User fills in: First Name, Last Name, Company, Email
2. **Submit** — Sends data to a backend endpoint (placeholder URL for now, swappable later)
3. **Draft Email Display** — Shows the returned draft email in a readable format
4. **Feedback Loop** — A text area below the draft where the user can type plain-text feedback and submit it back to the agent, which returns a revised draft. This can repeat as many times as needed.

### UI Layout
- Centered card layout, minimal and professional
- Step 1: Form with the 4 input fields + "Generate Email" button
- Step 2: Draft email displayed in a styled card/panel, with a feedback textarea and "Send Feedback" button below it
- Loading states while waiting for backend responses
- Ability to start over / create a new outreach

### Technical Notes
- Backend URL will be a configurable placeholder (easy to swap in later)
- Form validation with required fields and email format check
- All API calls via fetch, with proper error handling and loading indicators

