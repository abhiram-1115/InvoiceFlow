# InvoiceFlow

## [Launch the live application](https://invoiceflow-volopay.fairyjackrabbit5.chatgpt.site/)

**Live URL:** https://invoiceflow-volopay.fairyjackrabbit5.chatgpt.site/

An MCP-integrated invoicing workspace for freelancers and small businesses. Describe an invoice to Claude, let the assistant create a structured draft through an MCP tool, and review, edit, publish, and track the invoice in InvoiceFlow.

Opening the link creates a separate workspace for your browser. Use fictional client details when trying the demo.

## From extra work to an approved invoice

Try this in Claude after connecting the workspace:

> Studio North agreed to build a five-page website for Nova Digital for ₹50,000. The client now wants an analytics dashboard for ₹8,000 and 3 extra days. Compare the request with the agreement and use create_change_order for the additional work only, in INR.

1. Open **Change orders → Refresh → Review & share**. Edit the scope, extra fee and timeline.
2. **Create client link** freezes the terms. Send only the **client link**, never the workspace or MCP URL. Anyone holding the client link can submit the first and final decision with a typed name; identity is not independently verified.
3. For a demo, open that link in a separate browser and approve as a fictional reviewer. Declines cannot be converted.
4. Refresh and choose **Create invoice**. The approved extra fee becomes a draft due in 15 days. Retrying returns the same invoice. The original order is preserved even if the draft is edited. Linked invoices cannot be deleted.
5. Review and publish manually. Invoiced means a draft exists, not that payment was received.

Claude compares the text; no model runs in InvoiceFlow. Use fictional data. No automatic emails, signature verification or payment processing.

## Features

- React dashboard with invoice summaries, collection progress, search, sorting, and status filters.
- Responsive invoice editor with live totals, tax calculations, and multiple line items.
- Persistent invoice drafts and manual payment status tracking.
- Public, read-only customer invoice links, plus print/save-to-PDF.
- Claude integration via seven remote Model Context Protocol (MCP) tools.
- Workspace-scoped access keys and server-side input validation.
- No AI model, AI service API key, or inference calls inside InvoiceFlow.

## Architecture

```mermaid
flowchart LR
    User["User"] --> Claude["Claude / existing AI account"]
    Claude -->|"MCP over HTTPS"| Backend["InvoiceFlow Worker"]
    UI["React dashboard"] -->|"REST API"| Backend
    Backend --> DB[("D1 / SQLite")]
    Backend --> Public["Read-only invoice page"]
    Client["Customer"] --> Public
```

Claude understands the natural-language request and supplies structured arguments. The worker validates those arguments, performs deterministic calculations and database operations, and returns an invoice record. The user's AI account handles all reasoning; the app does not purchase model inference.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 19, CSS, Lucide icons |
| Build | esbuild |
| Backend | Cloudflare Workers (JavaScript) |
| Persistent storage | Cloudflare D1 (SQLite-compatible) |
| Local development | Node.js 24, built-in SQLite |
| Integration | MCP JSON-RPC over HTTPS |

## Run locally

Install **Node.js 24 or newer** and Git. No API keys are required.

```bash
git clone https://github.com/abhiram-1115/InvoiceFlow.git
cd InvoiceFlow
npm ci
npm run dev
```

Open http://localhost:3000 in your browser. The local development adapter saves its database in `.local/invoiceflow.sqlite`, which is ignored by Git.

```bash
npm test
npm run build
```

The integration test exercises the actual backend with SQLite, covering the MCP handshake and tool discovery, draft creation, editing, publishing, payment summaries, validation, workspace isolation, unpublishing and deletion. The build produces a portable Worker ES module in `dist/server/index.js`, with SQL schema migrations in `dist/drizzle/`.

The hosted app uses a D1 database. This repository intentionally excludes platform-specific project identifiers. For a separate Worker deployment, provision your own D1 database (binding name `DB`), apply both SQL migrations under `drizzle/` in numeric order (existing installations only need 0001_changes.sql), and deploy the built Worker with that binding configured. Review authentication, retention, limits and monitoring before real production use.

## Connect to Claude

1. Open the **live demo**.
2. Select **Connect Claude**, then **Copy MCP URL**.
3. Open Claude → Customize → Connectors → Add custom connector.
4. Name it InvoiceFlow, paste the copied URL, and choose No sign in when prompted. Enable the connector in the conversation.
5. Send a request like:

   > Create a draft invoice in InvoiceFlow from Studio North to Nova Digital for website development worth ₹20,000 and monthly maintenance worth ₹5,000. INR, zero tax, due in 15 days. Use create_invoice.

6. Return to InvoiceFlow. Refresh to see the draft, change maintenance to ₹7,000, save, and publish.
7. Open the customer invoice link in a separate tab. You can mark the invoice as paid manually.

A localhost URL cannot be reached by remote Claude. Use the deployed HTTPS application for the connector demonstration.

Your workspace MCP URL grants access to that workspace. **Do not publish it, commit it to Git, or share it with untrusted people.** The public invoice URL is separate and read-only.

## Available MCP tools

| Tool | Operation |
|---|---|
| `create_change_order` | Draft proposed extra work for human review |
| `list_change_orders` | List approval and conversion history without review links |
| `create_invoice` | Create a persistent draft |
| `list_invoices` | List workspace invoices |
| `get_invoice` | Retrieve one invoice by ID |
| `update_invoice` | Update draft/invoice fields |
| `get_payment_summary` | Return currency-grouped payment totals |

The application keeps publication, deletion and manual payment status under human control.

## Project structure

```text
frontend/
  App.jsx                  React interface and application state
  styles.css               Responsive styles and animations
worker/
  index.js                 Worker API, validation, MCP and public invoice page
drizzle/
  0000_initial.sql          Database schema
scripts/
  build-ui.mjs             React browser bundle
  build.mjs                Portable Worker build
  dev-server.mjs           Node/SQLite development server
  validate-artifact.mjs    Build artifact smoke check
tests/
  integration.test.mjs     Backend integration test
```

## Scope and limitations

This is an MVP with manual payment-status tracking; it does not collect payments or implement subscription billing. The demo uses unique workspace capability links, not full OAuth/team accounts. A production implementation should add token rotation, account identity, audit logs, rate limiting and database backups.

The proposed product model targets freelancers and agencies who need a durable invoice workflow without an additional AI API bill. Pricing and operating estimates are hypotheses, not measured business performance.

## Commit history

Commits are organized as a feature-by-feature import of the actual working MVP and subsequent React redesign. The source was prepared with AI-assisted development; commit timestamps reflect this repository import, not the original development dates.
