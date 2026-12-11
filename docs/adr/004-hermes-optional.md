# ADR-004: Hermes Agent is an optional runtime

Status: accepted, 2026-12-11.

## Context

An always-on assistant adds capture from a phone, schedules, webhooks, proactive reminders and long-running research. Hermes Agent (MIT, Python) already provides a messaging gateway, cron with delivery, webhook routes, delegation, a kanban for agent work and an MCP client ([research-and-comparison.md §1](../architecture/research-and-comparison.md)). Making any runtime a dependency would fail the goal that second-brain works without a specific agent runtime.

## Decision

- Hermes is the recommended always-on runtime, kept behind a boundary. Confidence: medium-high.
- Hermes reaches the knowledge only through the MCP server ([ADR-003](003-mcp-and-skills.md)) and the shared skills directory. It gets no file access to the vault.
- Hermes runs capture, the morning brief, the daily run, the weekly draft, the career digest, review-date reminders, webhook intake into `inbox/` and research.
- These stay outside Hermes: the data model, rules, ids, validation and audit (the core); the user's tasks and commitments (the vault, not the Hermes kanban); knowledge facts (not Hermes memory providers, whose `MEMORY.md` and `USER.md` hold only assistant preferences).
- A Hermes on a messaging channel gets `propose`, and `read` of non-people kinds only, by default. A work brain is never exposed to a messaging gateway or remote host unless `rules.md` allows it.

## Consequences

- Removing Hermes moves capture to coding-agent sessions and the CLI and schedules back to cron or launchd. Messaging is lost; no data or business rule is lost.
- The Hermes adapter is a set of recipes (MCP config, skills directory, cron and webhook routes), not code in the core.
- Open before deployment: Hermes toolset path restrictions and webhook auth (Q3), employer policy for a work brain on a home server (Q5), and outbound disclosure over messaging (Q7), all in target-architecture.md §5.15.

## Rejected options

- **Hermes as a required runtime, or its memory as the store** (option D1, 84 of 205): optimized for conversational recall, not an auditable record, and ties the product to one runtime.
- **OpenClaw:** weak trust boundaries between untrusted input and tool use, and a reported 41.7% of audited registry skills with substantive vulnerabilities.
- **Letta:** a full agent runtime with PostgreSQL, competing with Hermes; its memory is agent memory, not a record.
- **Building messaging, cron and delegation into second-brain:** recreates what Hermes and the OS scheduler already provide.

## Sources

- [target-architecture.md](../architecture/target-architecture.md) §1, §5.3, §5.15
- [research-and-comparison.md](../architecture/research-and-comparison.md) §1, §6
