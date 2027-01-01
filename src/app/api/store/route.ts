import { configure, deletePlayRecord, listPlayRecords, loadWorld, savePlayRecord, saveWorld, settings, start, vault, view } from "@/server/vault";
import { defaultManifest, readManifest, readNarratorInstructions, writeManifest } from "@/authoring/manifest";
import { validateStoryPackage } from "@/authoring/validate";
import { STORY_SPEC_VERSION } from "@/authoring/types";
import { isSceneConflict } from "@/storage/scene";
import { catalog, loadCampaign } from "@/storage/story-files";
import type { NarratorSave } from "@/storage/types";
import { isWorld } from "@/world/guard";
import { MAX_WORLD_REQUEST_BYTES } from "@/world/limits";
import { createSampleWorld } from "@/world/seed";

export const dynamic = "force-dynamic";

const MAX_BODY = MAX_WORLD_REQUEST_BYTES;

function publicNarrator(settings: NarratorSave): NarratorSave {
  return {
    provider: settings.provider,
    keys: { openai: "", xai: "", openrouter: "", nanogpt: "", compatible: "", anthropic: "", google: "" },
    model: settings.model ?? "",
    baseUrl: settings.baseUrl ?? "",
    saved: {
      openai: Boolean(settings.keys.openai),
      xai: Boolean(settings.keys.xai),
      openrouter: Boolean(settings.keys.openrouter),
      nanogpt: Boolean(settings.keys.nanogpt),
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
          return Response.json({scene:current ? view(current, await loadWorld(tx)) : null});
        }
        case "listStories": return Response.json({stories:await catalog(tx)});
        case "loadNarrator": return Response.json({narrator:publicNarrator(await settings(tx))});
        case "saveNarrator": await configure(tx,body.settings); break;
        case "loadStorySettings": {
          const world = await loadWorld(tx);
          return Response.json({ story: (await readManifest(tx)) ?? defaultManifest(world) });
        }
        case "saveStorySettings": {
          const world = await loadWorld(tx);
          const current = (await readManifest(tx)) ?? defaultManifest(world);
          const next = {
            ...current,
            premise: typeof body.premise === "string" ? body.premise : current.premise,
            tone: typeof body.tone === "string" ? body.tone : current.tone,
            genre: typeof body.genre === "string" ? body.genre : current.genre,
            pov: typeof body.pov === "string" ? body.pov : current.pov ?? "",
            tense: typeof body.tense === "string" ? body.tense : current.tense ?? "",
            contentStyle: typeof body.contentStyle === "string" ? body.contentStyle : current.contentStyle ?? "",
          };
          const result = validateStoryPackage({
            specVersion: STORY_SPEC_VERSION,
            world,
            narratorInstructions: await readNarratorInstructions(tx),
            story: next,
          });
          if (!result.ok) throw new Error(result.issues[0]?.message ?? "Invalid story settings.");
          writeManifest(tx, next);
          return Response.json({ story: next });
        }
        case "listPlayRecords": return Response.json({ records: await listPlayRecords(tx) });
        case "savePlayRecord":
          await savePlayRecord(tx, body.storyId, body.recordId, { name: body.name, values: body.values });
          break;
        case "deletePlayRecord":
          await deletePlayRecord(tx, body.storyId, body.recordId);
          break;
        default: return Response.json({error:"Unknown operation."},{status:400});
      }
      return Response.json({ok:true});
    });
  } catch (error) {
    if (isSceneConflict(error)) return Response.json({error:"Conflicting changes. Reload first."},{status:409});
    return Response.json({error:"Cannot open or write the file vault."},{status:500});
  }
}
