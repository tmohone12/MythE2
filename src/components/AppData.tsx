"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getClientStore } from "@/storage/client";
import type { StoryRecord } from "@/storage/types";
import { createSampleWorld } from "@/world/seed";
import type { World } from "@/world/types";

interface AppDataValue {
  world: World;
  stories: StoryRecord[];
  ready: boolean;
  error: string;
  saveWorld: (world: World) => Promise<void>;
  restoreSample: () => Promise<void>;
  refreshStories: () => Promise<void>;
}

const AppDataContext = createContext<AppDataValue | null>(null);

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const [world, setWorld] = useState<World>(() => createSampleWorld());
  const [stories, setStories] = useState<StoryRecord[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  const refreshStories = useCallback(async () => {
    const store = await getClientStore();
    setStories(await store.listStories());
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const store = await getClientStore();
        const [savedWorld, savedStories] = await Promise.all([store.loadWorld(), store.listStories()]);
        if (cancelled) return;
        setWorld(savedWorld);
        setStories(savedStories);
        setReady(true);
      } catch {
        if (cancelled) return;
        setError("Saved stories could not be opened. The sample world is still here.");
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveWorld = useCallback(async (next: World) => {
    const store = await getClientStore();
    await store.saveWorld(next);
    setWorld(next);
  }, []);

  const restoreSample = useCallback(async () => {
    const store = await getClientStore();
    const sample = await store.resetSample();
    setWorld(sample);
  }, []);

  const value = useMemo(
    () => ({ world, stories, ready, error, saveWorld, restoreSample, refreshStories }),
    [world, stories, ready, error, saveWorld, restoreSample, refreshStories],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataValue {
  const value = useContext(AppDataContext);
  if (!value) throw new Error("The world is not ready yet.");
  return value;
}
