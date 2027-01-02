# Authoring worlds with agents and the CLI

Treston can have Claude, Codex, Cursor, Hermes, or another MCP client build a story. The same authoring core also runs as the `mythe2` CLI. Both write through the vault lock, validation, and ledger. They do not edit vault files by hand.

Read [`STORY_SPEC.md`](STORY_SPEC.md) first. The JSON Schema is [`story.schema.json`](story.schema.json). Bloodlines are built-in `type-bloodline` records. Create a bloodline before a character lists it in `bloodlines`. Older stories without bloodlines still validate.

Places nest through `parent`. Build them top-down: create Westeros, then Crownlands with `parent` pointing at Westeros, then King's Landing, then the Red Keep, then the Throne Room. Optional `kind` is `region`, `realm`, `city`, `district`, `building`, `room`, `wilderness`, or `other`. `validate_story` reports a parent cycle. Older worlds without `kind` still load.

Raven may author opening threads and promises on `story.start.threads` and `story.start.promises`. Older packages may omit both. During play the narrator opens, updates, and resolves threads and records promises through tools. Code validates them.

Raven may also author character `skills`, starting `inventory`, item `properties`, place `travelDays`, `story.skills`, and `story.checksEnabled`. Older stories without those fields still load. Travel time, inventory, health, and dice stay in engine code.

Raven may author faction `strength`, `attitudePlayer`, `attitudes`, and `projects`, plus `story.eventTemplates` and `story.offscreenNpcGoals`. A character may carry `offscreenGoal`. Older faction records without those fields still load and receive defaults.

## CLI

From the repository root, after `npm install`:

```bash
npm run mythe2 -- --vault .mythe2 init --template example
npm run mythe2 -- --vault .mythe2 validate
npm run mythe2 -- --vault .mythe2 list
npm run mythe2 -- --vault .mythe2 show char-maera
npm run mythe2 -- --vault .mythe2 export --out ./exported-story
npm run mythe2 -- --vault ./other-vault import ./exported-story
npm run mythe2 -- --vault .mythe2 start --id archive-night
```

Templates: `blank`, `ember`, `example`.

`validate` is a dry run. It prints each problem with a path and a fix. A failed import or update leaves the vault unchanged. Importing the same package again reports that nothing changed. A world may have at most 500 file types and 5,000 records. CLI import reads the package from disk, so it is not limited by the HTTP body size.

Exports include secrets: private knowledge, narrator instructions, and any hidden lore in the vault. Keep export directories private.

`--json` prints machine-readable output.

The vault path defaults to `MYTHE2_DATA_DIR`, then `.mythe2`. Stop the web app before a long authoring session if you want a single writer, or rely on the vault lock.

## MCP server

The MCP server exposes the authoring core as tools. An agent should read the spec resource, then build the world.

Stdio, for local apps that launch a command:

```bash
MYTHE2_DATA_DIR=/absolute/path/to/vault npm run mcp
```

Streamable HTTP, bound to localhost by default:

```bash
MYTHE2_DATA_DIR=/absolute/path/to/vault npm run mcp:http
```

HTTP listens on `http://127.0.0.1:3310/mcp` unless you set `MYTHE2_MCP_HOST` and `MYTHE2_MCP_PORT`. If a bearer token is set in `MYTHE2_MCP_TOKEN`, every HTTP request must send `Authorization: Bearer <token>`. If the server binds beyond localhost, it refuses to start without that token.

HTTP requests must use an allowed Host header: localhost, `127.0.0.1`, `::1`, the bind host, or a host listed in `MYTHE2_MCP_ALLOWED_HOSTS`. A browser Origin, when present, must also be allowed. Request bodies larger than 32 MiB are rejected, which is enough for a story package at the world size cap of 500 types and 5,000 records.

MCP import and export paths must stay inside `MYTHE2_MCP_PATH_ROOT`, which defaults to the process working directory.

### Tools

| Tool | Use |
| --- | --- |
| `get_story_spec` | Read the spec and schema |
| `init_story` | Create a template world in an empty vault |
| `get_story` | Read the current package |
| `validate_story` | Dry-run the vault or a package |
| `import_story` | Write a whole package |
| `export_story` | Return or write JSON and Markdown |
| `list_records` / `get_record` / `search_records` | Find files |
| `create_record` / `update_record` | Change world files |
| `create_type` | Add a custom type, including reserved `type-faction` |
| `update_story` | Premise, tone, genre, rules, start, instructions, faction ids, event templates, off-screen NPC goals |
| `start_campaign` | Open a playthrough from the authored start |
| `get_campaign_state` | Read one playthrough's statuses, bonds, locations, narrator-created records, threads, and promises |
| `get_story_change_log` | Read the inspectable story change log for one playthrough |

Resources: `mythe2://story-spec`, `mythe2://story-schema`.

## Claude Desktop

Edit Claude Desktop's MCP config and add:

```json
{
  "mcpServers": {
    "mythe2": {
      "command": "npm",
      "args": ["run", "mcp"],
      "cwd": "/absolute/path/to/MythE2",
      "env": {
        "MYTHE2_DATA_DIR": "/absolute/path/to/vault"
      }
    }
  }
}
```

Restart Claude Desktop. Ask it to read the MythE2 story spec, then build a world.

## Claude Code

```bash
claude mcp add mythe2 -- npm run mcp
```

Run that from the MythE2 repository, or pass the same `cwd` and `MYTHE2_DATA_DIR` you use for Desktop. For HTTP:

```bash
claude mcp add --transport http mythe2 http://127.0.0.1:3310/mcp
```

If the HTTP server uses a token, add the `Authorization` header in the client config.

## Codex

In Codex MCP settings, add a stdio server:

```toml
[mcp_servers.mythe2]
command = "npm"
args = ["run", "mcp"]
cwd = "/absolute/path/to/MythE2"

[mcp_servers.mythe2.env]
MYTHE2_DATA_DIR = "/absolute/path/to/vault"
```

Or point Codex at the HTTP URL `http://127.0.0.1:3310/mcp` with the bearer token when HTTP is enabled.

## Cursor

Create `.cursor/mcp.json` in the project, or add the server in Cursor Settings → MCP:

```json
{
  "mcpServers": {
    "mythe2": {
      "command": "npm",
      "args": ["run", "mcp"],
      "env": {
        "MYTHE2_DATA_DIR": "/absolute/path/to/MythE2/.mythe2"
      }
    }
  }
}
```

## Generic MCP client

- Stdio: run `npm run mcp` with `MYTHE2_DATA_DIR` set.
- HTTP: `POST` streamable HTTP to `/mcp`. Send `Authorization: Bearer …` when a token is configured.

## VPS

The existing Compose app is unchanged: `docker compose up -d --build` in `deploy/vps` still starts only the web app on `127.0.0.1:3300`, with the library volume at `/var/lib/mythe2`. The host is reached over Tailscale.

To run the MCP HTTP server beside the app:

1. Copy `deploy/vps/.env.example` to `.env` if needed.
2. Set a long random `MYTHE2_MCP_TOKEN`.
3. Start the optional profile:

```bash
docker compose --profile mcp up -d --build
```

The MCP service uses the same `library` volume. By default Compose publishes it on `127.0.0.1:3310`. Inside the container the process binds `0.0.0.0`, so the token is required.

To reach MCP from another Tailscale machine, publish the port on the host Tailscale address instead of localhost, keep the token, and do not expose it on the public internet. Example override:

```yaml
services:
  mcp:
    ports:
      - "100.x.y.z:3310:3310"
```

Replace `100.x.y.z` with this host's Tailscale IP. Clients send `Authorization: Bearer <MYTHE2_MCP_TOKEN>`.

The web app remains a trusted single-user service. Keep both ports private.
