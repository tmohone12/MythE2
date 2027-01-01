# MythEngine agent rules

Every coding agent working in this repository must follow [docs/ENGINEERING_GUIDELINE.md](docs/ENGINEERING_GUIDELINE.md). That guideline is the architecture spec.

## Non-negotiables

- The language model is the storyteller and interpreter, not the world's database.
- Use typed entities with stable IDs. Cultures, houses, places, and relationships point at canonical records instead of copying their descriptions.
- Keep three layers: World for permanent lore, Campaign for one playthrough, and Scene for the immediate situation.
- Keep knowledge distinct from truth. A character may believe something false, or know something another character does not.
- The GM may only use a small tool surface: find, read, research, update, and run_rule. Code validates identities, permissions, types, and constraints. Generated prose never writes state directly.
- Exact mechanics live in code: travel, calendar, transfers, inventory, arithmetic, dice, and eligibility.
- Every accepted state change is an identifiable event tied to its originating turn. Changes are transactional, validated, and idempotent. A retried turn must not apply twice.
- Inspect Turn exists so a bad turn can be diagnosed: missing context, a contradicted fact, or incorrect saved state.
- Keep a modular monolith with separate boundaries for providers, retrieval, rules, persistence, and UI.
- Do not add a database, agent, or model call without a measured need.

## Storage note

The guideline names PostgreSQL as the persistence target. The published app cannot use the host's database plan on this account, so the live app keeps a browser storage adapter behind the same repository boundary. Do not declare a hosted database for publish unless that plan is available. Schema and migrations for PostgreSQL live in `db/migrations/`, not in a top-level `migrations/` folder, because a top-level migrations folder makes publish try to create a hosted database.
