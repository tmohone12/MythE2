# MythEngine — Greenfield Engineering Guideline

## Objective

Build a modular, model-agnostic AI roleplay engine inspired by CraftRPGs' Harness 2.1, designed for persistent worlds, autonomous characters, coherent storytelling and mechanically consistent gameplay.

The language model should be the storyteller and interpreter of the world, not the world's database.

## 1. World architecture

Separate the engine into three layers:

- **World:** permanent lore, geography, ancestry, cultures, religions, factions and rules.
- **Campaign:** the evolving history, relationships, characters and events unique to each playthrough.
- **Scene:** the immediate situation, location, participants, time and relevant information.

Use typed entities with stable identifiers. A character's culture, house, location and relationships should reference canonical records rather than duplicate their descriptions. Use structured fields for facts and Markdown for richer lore.

Keep knowledge distinct from truth. An NPC may believe something false or possess information another character does not know.

## 2. GM runtime

The GM should primarily handle:

- Narrative and dialogue.
- NPC intentions, emotions and decisions.
- Interpretation of ambiguous situations.
- Organic development of the story.

Give the GM a small, reliable tool surface inspired by Craft:

- `find()`: resolve names to stable entity IDs.
- `read()`: retrieve specific entities and fields.
- `research()`: retrieve relevant lore and historical events with source IDs.
- `update()`: propose typed changes to canonical state.
- `run_rule()`: invoke deterministic game mechanics.

Validate identities, permissions, types and constraints in code. Never allow arbitrary generated prose to modify the database directly.

Prefer one GM generation for ordinary turns. Allow additional tool rounds when genuinely necessary, rather than imposing a separate classifier or extraction model on every turn.

## 3. Context compiler

Construct each request from independently managed context layers:

- Stable GM instructions and world premise.
- Current scene and active participants.
- Key character facts, relationships and motivations.
- Relevant cultural and religious definitions.
- Compact long-term story summary.
- Latest chapter and recent dialogue.
- Retrieved memories and applicable situational rules.

Rank evidence by relevance, authority, recency and viewpoint. Enforce visibility before retrieval, not after the prompt is assembled.

Borrow Craft's key-field retention: keep important NPC facts available across related turns, while dropping large tool results that are no longer relevant. Invalidate retained facts when entities change, the scene changes or the viewpoint changes.

A larger context window is not a substitute for better context selection.

## 4. Memory and continuity

Maintain three separate memory systems:

- **Episodic:** events and dialogue, with chronology and participants.
- **Semantic:** durable facts, knowledge, promises and relationships.
- **Narrative:** chapter and arc summaries.

Compact dialogue at natural scene boundaries or a token threshold, rather than relying exclusively on a fixed turn count.

Summaries help the GM recall the story but must never overwrite authoritative state. Older chapters remain searchable through hybrid lexical, semantic and relationship-based retrieval.

## 5. Rules and simulation

Implement exact mechanics as normal code, not prompt instructions.

Examples include travel time, calendar progression, resource transfers, inventory, arithmetic, dice and eligibility checks.

Use three forms of rules:

- Always-on principles for universal behavior.
- Situational instructions for specific contexts.
- Deterministic functions for exact outcomes.

Resolve mechanical consequences before narrating them when they affect the story. Apply bookkeeping after narration only where it cannot contradict what happened.

The GM retains authority over ambiguous human behavior. Avoid reducing every interaction to a rigid relationship score.

## 6. Persistence and event ledger

Use a single file-backed source of truth:

- Markdown for biographies, cultures, religions, lore, chapters and GM instructions.
- JSON for stable IDs, schemas, relationships, inventory, character state, time and locations.
- JSONL for append-only turns and changes. Retry and Undo append revisions.
- Disposable in-memory indexes for keyword search, backlinks and relationship traversal over visible records.
- Deterministic code for mechanics and schema validation.

Serialize writes under a vault lock, recover interrupted commits before reads, and recheck revisions after generation. Never hold the lock across model calls.

Record each accepted world-state change as an identifiable event tied to its originating turn.

State changes must be transactional, validated and idempotent. A retried turn must not duplicate a transaction, invent a second child or advance the calendar twice.

Save narration, committed state changes and turn status consistently. Support replay, checkpoints and branch-based rollback. Never replay a previously committed turn just because its diagnostic receipt was missing.

## 7. Observability

Build an Inspect Turn feature from day one, drawing on Craft's diagnostic system and lessons from the previous MythEngine.

For each turn, record:

- Model and prompt version.
- Context actually delivered, including omitted evidence.
- Retrieval sources and triggered rules.
- Tool requests and validated results.
- Proposed versus committed state changes.
- Token usage, latency, model calls and errors.

Make it possible to distinguish missing context, a model contradicting known information, and incorrect persisted state. Restrict sensitive and hidden evidence to authorized debug views.

## 8. Engineering and extensibility

Use a modular monolith with local files. Keep provider adapters, retrieval, rules, persistence and UI boundaries separate.

Expose a validated authoring interface so Raven, Pi or other coding agents can create worlds without bypassing the engine's integrity rules. Add JSON/Markdown import-export and eventually a CLI.

Do not introduce a new database, agent or model call simply because it is fashionable. Every component must solve a measured problem.

## 9. Implementation order

1. Build the entity schema and persistent event ledger.
2. Implement one playable scene with the GM, typed tools and context compiler.
3. Add scoped knowledge, retrieval and chapter compaction.
4. Add deterministic mechanics, checkpoints and turn inspection.
5. Expand into factions, economics, politics, autonomous world simulation and creator tools.

Before expanding, verify one small synthetic scenario containing two NPCs, a hidden secret, an existing promise, a resource transfer and a location change. Verify that the GM knows the correct facts, never gives the wrong NPC the secret, preserves state after restart, and does not repeat changes when a turn is retried.

**Definition of success:** The world remains coherent even when the model changes, the campaign grows, or a request fails.

## References

- Craft Harness 2.1: https://www.craftrpgs.com/patch-notes/patch-notes-b0-054-new-gm-tools-scripts
- Context and memory: https://www.craftrpgs.com/docs/working-with-ai
- Turn inspection: https://www.craftrpgs.com/docs/debugging-a-gm-turn
- Scripts: https://www.craftrpgs.com/docs/scripts
