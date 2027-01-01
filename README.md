# MythEngine

MythEngine is a tabletop RPG world builder and story player. A world is a set of typed files: characters, races, cultures, gods, places, items, and any custom type you define.

Players read clean story pages and play a story. Builder tools live in a separate workshop. Shared definitions such as High Valyrian live once, and every character who points at them shows the same explanation.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The sample world loads on its own. With no narrator key, a built-in stand-in tells the story.

## Narrator keys

Add an OpenAI, xAI, Anthropic, or Google key in the builder under Narrator, or set `OPENAI_API_KEY`, `XAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GOOGLE_API_KEY`. Keys stay on the server.

## Check

```bash
npm test
npm run typecheck
npm run lint
```

## What is here now

- Typed world files, including reference fields and custom file types
- Character pages that show race, culture, and gods inline
- A play screen where the narrator reads the world and answers the player
- A separate builder for creating and editing files
- A sample world with Aurion of House Vael

Nested maps, a worldbuilding assistant, and rules scripts are later milestones.
