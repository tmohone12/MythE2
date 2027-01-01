import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as images } from "@/app/api/images/route";
import { GET as media } from "@/app/api/media/route";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mythe2-images-"));
  vi.stubEnv("MYTHE2_DATA_DIR", dir);
  vi.stubEnv("IMAGE_PROVIDER", "standin");
  vi.stubEnv("IMAGE_API_KEY", "");
  vi.stubEnv("NARRATOR_API_KEY", "");
  vi.stubEnv("XAI_API_KEY", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

it("saves a generated portrait in the vault and serves the composed prompt", async () => {
  const generated = await images(
    new Request("http://localhost/api/images", {
      method: "POST",
      body: JSON.stringify({ kind: "portrait", entityId: "char-aurion" }),
    }),
  );
  expect(generated.status).toBe(200);
  const payload = (await generated.json()) as { image: { href: string; prompt: string }; composed: { prompt: string } };
  expect(payload.composed.prompt).toContain("Art direction:");
  expect(payload.composed.prompt).toContain("Ancestry:");
  expect(payload.image.prompt).toBe(payload.composed.prompt);

  const stored = JSON.parse(await readFile(join(dir, "media/char-aurion/portrait.json"), "utf8")) as {
    entityId: string;
    prompt: string;
    bytesBase64: string;
  };
  expect(stored.entityId).toBe("char-aurion");
  expect(stored.prompt).toContain("Painted classic");
  expect(stored.bytesBase64.length).toBeGreaterThan(20);

  const file = await media(new Request("http://localhost/api/media?id=char-aurion&kind=portrait"));
  expect(file.status).toBe(200);
  expect(file.headers.get("content-type")).toContain("image/svg+xml");
  expect(await file.text()).toContain("Aurion");
});
