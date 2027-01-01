# Gap list against the engineering guideline

## Implemented through the first playable scene

- Typed world entities, campaign and scene layers, scoped knowledge and event replay. The vault stores world definitions as a JSON manifest and editable Markdown.
- Each story has a JSON starting checkpoint, Markdown chapters, an append-only JSONL history, and a JSON state projection. A stale revision causes a conflict. The server owns all commits.
- The GM runtime validates explicit Do commands before narration, compiles a bounded player-view scene, and requests prose directly. It permits up to three distinct tool requests only on demand. `find` returns identities, `read` selects fields, `research` returns sourced lore, scoped beliefs and event history. `run_rule` previews mechanics; `update` proposes typed changes constrained by the authorized outcome. Ordinary prose never commits changes.
- The latest turn has a player-visible receipt. Retry reuses event IDs; Undo restores the previous active state. Both append revisions without deleting history. The stand-in runs without keys.

## Remaining

- Step 3: chapter and arc Markdown are derived from the active branch, not independent facts. Archive lookup uses lexical and limited concept matching with participant names, not general semantic inference. Historical state is replayed against the current world, not a versioned world snapshot. Large histories still require full reads and summary reconstruction.
- Step 4: travel duration and eligibility, inventory, dice, branching checkpoint history, and authorized inspection of delivered prompts, omitted evidence, tool arguments/results, token usage and failed turns. Current diagnostics are summaries only.
- Live narrator providers can be selected with environment settings, including OpenAI-compatible services. Mocked provider tests cover tool rounds, streaming, and failed turns. A paid live model still needs a real key on the host. The player-facing prompt excludes other holders’ private knowledge; distinct autonomous NPC generations are not implemented.
- The current storage API assumes a trusted single-user installation. Do not expose it as an authenticated multi-user service. Large journals still need incremental persistence.
- Authoring now has a story spec, validated import/export, an MCP server, and a CLI. Faction simulation remains a later step; packages may reserve `type-faction` files and `story.factionIds`.