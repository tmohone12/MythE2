# MythE2

MythEngine is a tabletop RPG world builder and story player. A world is a set of typed files: characters, races, bloodlines, cultures, gods, places, items, and any custom type you define.

Players read clean story pages and play a story. Builder tools live in a separate workshop. Shared definitions such as High Valyrian live once, and every character who points at them shows the same explanation.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The sample world loads on its own. With no narrator key, a built-in stand-in tells the story.

Run on local Linux storage with `flock` available. The server owns `.mythe2/` in its working directory; set `MYTHE2_DATA_DIR` to an absolute private path for deployment. No previous data is imported. See `deploy/vps/README.md`.

- `world/world.json` holds typed records and stable references; prose lives in Markdown. `world/changes.jsonl` records builder changes.
- `gm/instructions.md` holds the owner's style and tone. The engine always adds its core GM rules on top. `private/narrator.json` may contain plaintext secrets. Never publish the vault.
- `stories/<id>/initial.json` pins starting state. `turns.jsonl` holds commands and events, `state.json` the current projection, and `chapters/<reply-id>.md` the narration. Retry and Undo preserve earlier records.
- Stop the server before external edits and backups. Copy the entire directory including hidden files. Do not manually edit generated state or logs.

## Images

Portraits use the story's art direction first, then the character bio, race record, any visual bloodline markers, and appearance. Open a character and choose **Paint portrait**. The composed prompt is shown so you can check it, and **Regenerate** paints again. With no image key, the app stores a stand-in portrait.

Set `IMAGE_PROVIDER`, `IMAGE_MODEL`, and either `IMAGE_API_KEY` or the existing OpenRouter `NARRATOR_API_KEY`. xAI uses `XAI_API_KEY`. The story look lives in the builder under **Story look**.

## Narrator keys

Add an OpenAI, xAI, OpenRouter, NanoGPT, OpenAI-compatible, Anthropic, or Google key in the builder under Settings, or set the matching environment values. For a server, set `NARRATOR_PROVIDER`, the key, and `NARRATOR_MODEL`. OpenRouter uses `https://openrouter.ai/api/v1`. NanoGPT uses `https://api.nano-gpt.com/api/v1`. A server that still sets `NARRATOR_PROVIDER=compatible` with an OpenRouter base URL keeps working and appears as OpenRouter in Settings. Other OpenAI-compatible services need a base URL and key. Settings can list live models from the provider. Keys are never shown back to the browser. Players never see model names. With no key, the stand-in tells the story.

Every live provider path sends the GM tools with tool choice auto. If a model returns no tool calls, the turn still saves as prose. Prefer a tool-capable model such as GPT-4o mini, Claude Sonnet, Gemini Flash, or Grok when new characters, threads, or promises must be saved. Some flash models may narrate a stranger without calling a tool.

## Build a story with an agent or the CLI

Read `docs/STORY_SPEC.md` for the story parameters. Agents can connect through the MCP server. The same authoring core is available as `npm run mythe2`. See `docs/AUTHORING.md`.

```bash
npm run mythe2 -- --vault .mythe2 init --template example
npm run mythe2 -- --vault .mythe2 validate
npm run mcp
```

## Check

```bash
npm test
npm run typecheck
npm run lint
```

## What is here now

- Typed world files, including reference fields and custom file types
- Character pages that show race, bloodline, culture, and gods inline
- A play screen with Do, Say, and Story turns, plus Continue, Retry, and Undo
- A card library for the world, characters, bloodlines, places, and saved stories
- Character portraits and optional scene images, painted only when you ask
- A separate builder for creating and editing files
- A sample world with Aurion of House Vael
- A layered entity schema and an event ledger for accepted state changes
- Typed factions, a world clock, and rumor spread after in-game time advances

## Play the first scene

Start as Aurion. In **Do**, try `pay 2 marks to Lysara Vael`, `go to The Glass Harbor`, then `wait 1 day`. Payment requires a unique, co-located character and sufficient marks. Travel uses place names. A walk inside a building takes minutes, a trip across a city takes hours, and a journey between cities takes days. Waiting accepts 1–30 days. After time advances, the world clock updates faction pressures and may commit a world event. Rumors reach only plausible characters. Say and Story never trigger mechanics. Retry replaces narration without repeating events. Undo removes the last turn and its effects.

Open **Inspect turn** below the latest reply for balance, day, model, tools, sources, event IDs, and the latest world-clock tick. `/api/world-clock?storyId=` shows candidates, dice, the director pick, and committed events. Narration streams onto the play screen as it is written. The turn is saved only after a complete response and successful file commit. See `docs/GAP_LIST.md` for limitations.
