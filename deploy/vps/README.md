# MythE2 single-host deployment

Run `docker compose up -d --build` here. The app listens on `127.0.0.1:3300` and stores files in the `library` volume mounted at `/var/lib/mythe2` (UID 1001). Keep this single-user app private. Use local Linux storage with file locking, not a shared network drive.

Stop the app before copying the entire volume, including hidden recovery files and private settings. Restore into an empty directory with the same owner. Never merge logs or use `down -v` for upgrades.

## Narrator

Copy `.env.example` to `.env` and set the narrator values before starting Compose. Leave every key blank to keep the built-in stand-in.

Choose one of these:

1. OpenAI
   - `NARRATOR_PROVIDER=openai`
   - `OPENAI_API_KEY=` your OpenAI key
   - `NARRATOR_MODEL=` optional, default `gpt-4o-mini`

2. xAI (Grok)
   - `NARRATOR_PROVIDER=xai`
   - `XAI_API_KEY=` your xAI key
   - `NARRATOR_MODEL=` optional, default `grok-3-mini`

3. OpenRouter
   - `NARRATOR_PROVIDER=openrouter`
   - `OPENROUTER_API_KEY=` or `NARRATOR_API_KEY=`
   - `NARRATOR_MODEL=` the model name, for example `z-ai/glm-4.7`
   - A live server may keep `NARRATOR_PROVIDER=compatible` with `NARRATOR_BASE_URL=https://openrouter.ai/api/v1`. Settings will show OpenRouter.

4. NanoGPT
   - `NARRATOR_PROVIDER=nanogpt`
   - `NANOGPT_API_KEY=` or `NARRATOR_API_KEY=`
   - `NARRATOR_MODEL=` the model name

5. Other OpenAI-compatible services, including Z.ai
   - `NARRATOR_PROVIDER=compatible`
   - `NARRATOR_BASE_URL=` the service base URL
   - `NARRATOR_API_KEY=` the service key
   - `NARRATOR_MODEL=` the model name
   - Z.ai example: `NARRATOR_BASE_URL=https://api.z.ai/api/paas/v4` and `NARRATOR_MODEL=glm-4.7`

`NARRATOR_PROVIDER=auto` uses an OpenRouter key first, then NanoGPT, then compatible, then OpenAI, then xAI. If no key is set, the stand-in tells the story.

## Images

Leave image keys blank to keep stand-in portraits. To paint real images:

1. OpenRouter
   - `IMAGE_PROVIDER=openrouter`
   - `IMAGE_API_KEY=` or reuse `NARRATOR_API_KEY`
   - `IMAGE_MODEL=` optional, default `google/gemini-2.5-flash-image`
2. xAI
   - `IMAGE_PROVIDER=xai`
   - `XAI_API_KEY=` your xAI key
   - `IMAGE_MODEL=` optional, default `grok-imagine-image`

`IMAGE_PROVIDER=auto` uses OpenRouter if a key is present, then xAI, then the stand-in.

After editing `.env`, rebuild or restart the app so it picks up the new values:

```bash
docker compose up -d --build
```

## Optional MCP authoring server

`docker compose up` still starts only the web app. To let an AI agent build stories against the same library volume, set `MYTHE2_MCP_TOKEN` in `.env` and start the optional profile:

```bash
docker compose --profile mcp up -d --build
```

The MCP HTTP server is published on `127.0.0.1:3310` by default. The process inside the container binds beyond localhost, so it will not start without the token. Clients send `Authorization: Bearer <token>` to `/mcp`. The default Compose app build uses the `runner` image stage, so `docker compose up` still starts the game rather than the MCP server.

To reach MCP over Tailscale, publish `3310` on this host's Tailscale IP instead of `127.0.0.1`, keep the token, and leave the port off the public internet. See `docs/AUTHORING.md`.
