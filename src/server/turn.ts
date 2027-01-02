import { isDeepStrictEqual } from "node:util";
import { newId } from "@/world/ids";
import { buildArchive } from "@/story/archive";
import { formatPlayerAction, isActionMode } from "@/story/actions";
import { cleanPlayerText, runScene } from "@/story/run";
import { undoLastTurn, withoutLastNarrator } from "@/story/history";
import { NarratorError } from "@/story/providers";
import { fileId, loadCampaign, saveSceneFiles } from "@/storage/story-files";
import { lastMessageId, SceneConflictError } from "@/storage/scene";
import { loadWorld, settings, vault, view, type Campaign } from "./vault";
import { composeNarratorInstructions, readManifest } from "@/authoring/manifest";
import { advanceWorldClock } from "./world-clock";
import { embedQuery, loadEmbeddingCache, refreshEmbeddings, serializeEmbeddingCache } from "@/story/embedding-store";
import { encodeVector } from "@/story/embeddings";

function intent(raw: Record<string,unknown>) {
  const {kind, revision, mode} = raw;
  if (kind !== "turn" && kind !== "open" && kind !== "retry" && kind !== "continue" && kind !== "undo") throw new NarratorError("Unknown action.");
  if (!Number.isSafeInteger(revision) || typeof revision !== "number" || revision < 1 ||
      (kind === "turn" && !isActionMode(mode)) || Object.keys(raw).some(key => !["storyId","kind","revision","requestId","mode","text"].includes(key))) {
    throw new NarratorError("Invalid turn request.");
  }
  const storyId = fileId(raw.storyId as string);
  const id = fileId(raw.requestId as string);
  const text = kind === "turn" ? cleanPlayerText(raw.text) : null;
  const fingerprint = JSON.stringify([storyId,kind,revision,mode,text]);
  return { kind, revision, storyId, mode: isActionMode(mode) ? mode : "do" as const, text, id, fingerprint } as const;
}

function check(current: Campaign | null, cmd: ReturnType<typeof intent>) {
  if (!current) throw new NarratorError("Unknown story.");
  if (current.requests.has(cmd.id)) {
    if (current.requests.get(cmd.id) !== cmd.fingerprint) throw new SceneConflictError();
    return true;
  }
  if (current.revision !== cmd.revision) throw new SceneConflictError();
  return false;
}

export async function playTurn(
  raw: Record<string,unknown>,
  generate?: Parameters<typeof runScene>[1],
  onText?: Parameters<typeof runScene>[2],
) {
  const cmd = intent(raw);
  // Never hold the filesystem lock while waiting for a provider.
  const read = await vault(async tx => {
    const current = await loadCampaign(tx, cmd.storyId);
    if (check(current, cmd)) return { replay: view(current!, await loadWorld(tx)) };
    const world = await loadWorld(tx);
    const rawInstructions = await tx.read("gm/instructions.md");
    const story = await readManifest(tx);
    const instructions = composeNarratorInstructions(rawInstructions ?? "", story);
    if (!instructions?.trim() || instructions.length > 32000) throw new Error("Invalid GM instructions.");
    return { current: current!, world, instructions, story, narrator: await settings(tx), embeddings: await tx.read(`stories/${cmd.storyId}/memory/embeddings.jsonl`) ?? await tx.read(`stories/${cmd.storyId}/memory/embeddings.json`) };
  });
  if (read.replay) return read.replay;
  const {current,world,instructions,story: storyManifest,narrator,embeddings} = read;
  const { story, messages } = current.scene;
  const journal = story.journal ?? [];
  const latest = journal.at(-1);
  if ((cmd.kind === "open") !== !messages.length) throw new SceneConflictError();
  let next = messages.slice();
  const updated = { ...story, updated_at:new Date().toISOString() };
  let pendingEmbeddings: { records: import("@/story/embeddings").EmbeddingRecord[]; appended: import("@/story/embeddings").EmbeddingRecord[]; rewrite: boolean } | undefined;
  if (cmd.kind === "undo") {
    if (!latest || journal.length < 2) throw new NarratorError("No turn to undo.");
    next = undoLastTurn(messages);
    updated.journal = journal.slice(0,-1);
    updated.place_id = latest.origin;
  } else {
    if (cmd.kind === "retry") next = withoutLastNarrator(messages);
    if (cmd.text) next.push({id:newId("player"), role:"player", content:formatPlayerAction(cmd.mode,cmd.text),action_mode:cmd.mode});
    const replyId = newId("reply");
    // Rebuild from active Markdown, never from externally editable derived summaries.
    const archive = buildArchive(story.id, story.character_id, journal, next);
    const cached = await loadEmbeddingCache(embeddings ?? null);
    const narratorConfig = { provider: narrator.provider, baseUrl: narrator.baseUrl, keys: narrator.keys };
    const refreshed = await refreshEmbeddings(archive.archived, cached, narrator.keys.openrouter, narratorConfig);
    const queryVector = await embedQuery(cmd.text ?? next.at(-1)?.content ?? "", narrator.keys.openrouter, narratorConfig);
    const result = await runScene({kind:cmd.kind, storyId:story.id, replyId, journal, world, instructions, story: storyManifest, initial:current.initial,
      overlay: current.overlay, archive, history:archive.current, messages: next, embeddingVectors: refreshed.vectors, queryVector, placeId:story.place_id, characterId:story.character_id, characterSlug:story.character_slug,
      playerText:cmd.text, mode:cmd.mode, provider:narrator.provider, keys:narrator.keys, model:narrator.model, baseUrl:narrator.baseUrl}, generate, onText);
    updated.journal = [...(cmd.kind === "retry" ? journal.slice(0,-1) : journal), result.entry];
    pendingEmbeddings = {
      records: refreshed.records,
      appended: refreshed.appended,
      rewrite: cmd.kind === "retry" || refreshed.records.length < cached.length,
    };
    updated.place_id = result.locationId;
    next.push({id:replyId,role:"narrator",content:result.content,action_mode:null});
  }
  return vault(async tx => {
    const latest = await loadCampaign(tx,cmd.storyId);
    if (check(latest,cmd)) return view(latest!, world);
    if (!isDeepStrictEqual(latest!.scene, current.scene) || !isDeepStrictEqual(await loadWorld(tx), world) ||
        composeNarratorInstructions(await tx.read("gm/instructions.md") ?? "", await readManifest(tx)) !== instructions) throw new SceneConflictError();
    await saveSceneFiles(tx,world,updated,next,lastMessageId(messages),cmd);
    if (pendingEmbeddings) {
      const path = `stories/${cmd.storyId}/memory/embeddings.jsonl`;
      if (pendingEmbeddings.rewrite || pendingEmbeddings.appended.length === 0) {
        tx.write(path, serializeEmbeddingCache(pendingEmbeddings.records));
      } else {
        for (const record of pendingEmbeddings.appended) {
          tx.append(path, {
            id: record.id,
            model: record.model,
            hash: record.hash,
            vector: encodeVector(record.vector),
          });
        }
      }
    }
    const savedCampaign = await loadCampaign(tx, cmd.storyId);
    return view(savedCampaign!, world);
  }).then(async saved => {
    const clocked = saved.latest?.events.some(event => event.kind === "record_sim_tick");
    const pendingWorld = saved.latest?.events.some(event =>
      event.kind === "advance_calendar" || event.kind === "advance_time" ||
      event.kind === "set_relationship" || event.kind === "resolve_promise" || event.kind === "resolve_thread" ||
      event.kind === "gain_item" || event.kind === "lose_item" || event.kind === "record_check" || event.kind === "move");
    if (cmd.kind !== "undo" && pendingWorld && !clocked) {
      return (await advanceWorldClock(cmd.storyId)) ?? saved;
    }
    return saved;
  });
}