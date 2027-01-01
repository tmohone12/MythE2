import { configure, loadWorld, saveWorld, settings, start, vault, view } from "@/server/vault";
import { isSceneConflict } from "@/storage/scene";
import { catalog, loadCampaign } from "@/storage/story-files";
import type { NarratorSave } from "@/storage/types";
import { isWorld } from "@/world/guard";
import { createSampleWorld } from "@/world/seed";

export const dynamic = "force-dynamic";

const MAX_BODY = 1_000_000;

function publicNarrator(settings: NarratorSave): NarratorSave {
  return {
    provider: settings.provider,
    keys: { openai: "", xai: "", compatible: "", anthropic: "", google: "" },
    saved: {
      openai: Boolean(settings.keys.openai),
      xai: Boolean(settings.keys.xai),
      compatible: Boolean(settings.keys.compatible),
      anthropic: Boolean(settings.keys.anthropic),
      google: Boolean(settings.keys.google),
    },
  };
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return Response.json({error:"Request too large."}, {status:413});
  try {
    const body = JSON.parse(raw);
    return await vault(async tx => {
      switch (body.op) {
        case "loadWorld": return Response.json({world:await loadWorld(tx)});
        case "saveWorld":
          if (!isWorld(body.world)) throw new Error("Invalid world.");
          await saveWorld(tx,body.world);
          break;
        case "resetSample": {
          const world = createSampleWorld();
          await saveWorld(tx,world,{repairStory:true});
          return Response.json({world});
        }
        case "start": await start(tx,body.id,body.characterId); break;
        case "scene": {
          const current = await loadCampaign(tx,body.id);
          return Response.json({scene:current ? view(current) : null});
        }
        case "listStories": return Response.json({stories:await catalog(tx)});
        case "loadNarrator": return Response.json({narrator:publicNarrator(await settings(tx))});
        case "saveNarrator": await configure(tx,body.settings); break;
        default: return Response.json({error:"Unknown operation."},{status:400});
      }
      return Response.json({ok:true});
    });
  } catch (error) {
    if (isSceneConflict(error)) return Response.json({error:"Conflicting changes. Reload first."},{status:409});
    return Response.json({error:"Cannot open or write the file vault."},{status:500});
  }
}
