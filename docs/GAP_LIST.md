# Gap list against the engineering guideline

Audit of the current MythEngine app against `docs/ENGINEERING_GUIDELINE.md`.

## Already fits

- The sample world already uses typed files and stable IDs. A character points at race, culture, gods, and home instead of copying those descriptions.
- Shared lore such as High Valyrian is stored once and shown inline.
- The play screen and builder already keep the model out of direct page rendering. The narrator reads world context prepared by code.
- Deterministic helpers already exist for a few play actions, such as formatting Do, Say, and Story turns.
- The published app already keeps stories without a hosted database, which is required until a database plan is available.

## Must change

- There is no World / Campaign / Scene split. The saved document is one world file list. Playthrough state, such as the current place, lives on the story record.
- Lore and facts are mixed in the same field values. There is no separate Markdown lore field.
- Knowledge is not stored apart from truth. Every reader sees the same file text.
- There is no event ledger. Builder saves and story turns overwrite the latest document. A retry is handled in the play screen, not by an idempotent turn record.
- There is no checkpoint or replay foundation.
- The GM has no validated tools (`find`, `read`, `research`, `update`, `run_rule`). The current narrator receives a prepared prompt and returns prose.
- There is no context compiler, memory split, or visibility check before prompt assembly.
- There is no Inspect Turn record.
- Persistence is a browser document store, with a PostgreSQL adapter only for the old world document. There is no repository boundary around the new engine state.
- Exact campaign mechanics such as resource transfer and calendar advance are not in the engine yet.

## Step 1 scope

Step 1 adds the entity schema, sample migration, knowledge records, and the event ledger. Later steps add the GM tools, context compiler, memory, mechanics beyond the ledger tests, and Inspect Turn.

## Closed in step 1

- World, Campaign, and Scene layers now exist, with the Ember Coast sample migrated onto them.
- Entities keep stable IDs, structured fields, Markdown lore, and references to canonical records.
- Knowledge is stored apart from truth, including a private fact and a false belief.
- Accepted campaign changes go through a validated, idempotent event ledger with checkpoint and replay foundations.
- Persistence sits behind a repository boundary. PostgreSQL is implemented and tested locally. The published app still uses the browser adapter.
