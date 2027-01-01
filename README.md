# MythEngine

MythEngine is a tabletop RPG world builder. A world is a set of typed files: characters, races, cultures, gods, places, items, and any custom type you define.

Players read clean story pages. Builder tools live in a separate workshop. Shared definitions such as High Valyrian live once, and every character who points at them shows the same explanation.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The sample world loads on its own. No API keys are required.

## Check

```bash
npm test
npm run typecheck
npm run lint
```

## What is here now

- Typed world files, including reference fields and custom file types
- Character pages that show race, culture, and gods inline
- A separate builder for creating and editing files
- A sample world with Aurion of House Vael

AI narration, nested maps, a worldbuilding assistant, and rules scripts are later milestones.
