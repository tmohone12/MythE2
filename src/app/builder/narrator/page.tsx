import { loadNarratorSettingsView } from "@/server/narrator-settings";
import { saveNarratorAction } from "@/server/actions";

function statusLine(configured: boolean, fromEnv: boolean, label: string): string {
  if (configured && fromEnv) return `${label} key is available from the app settings.`;
  if (configured) return `${label} key is saved.`;
  return `No ${label} key yet.`;
}

export default async function NarratorSettingsPage() {
  const settings = await loadNarratorSettingsView();
  const usingStandIn = settings.active === "standin";

  return (
    <main className="page narrow">
      <p className="builder-banner">World builder</p>
      <h1>Narrator</h1>
      <p className="lede">
        The narrator tells the story. Players never see keys, model names, or technical details.
      </p>
      {usingStandIn ? (
        <p className="note">
          No narrator key is set, so the game uses a built-in stand-in. You can play now. To use OpenAI or Grok, add a key below, or add it in the app secrets. Anthropic and Google keys work too.
        </p>
      ) : (
        <p className="ok">A narrator key is ready. New story turns will use it.</p>
      )}

      <form action={saveNarratorAction} className="stack" style={{ marginTop: 28 }}>
        <label>
          Narrator
          <select name="provider" defaultValue={settings.provider}>
            <option value="auto">Use whichever key is available</option>
            <option value="standin">Built-in stand-in</option>
            <option value="openai">OpenAI</option>
            <option value="xai">xAI (Grok)</option>
            <option value="anthropic">Anthropic</option>
            <option value="google">Google</option>
          </select>
        </label>

        <label>
          OpenAI key
          <input name="openaiKey" type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
        </label>
        <p className="note">{statusLine(settings.openaiConfigured, settings.openaiFromEnv, "OpenAI")}</p>
        <label className="checks">
          <span>
            <input type="checkbox" name="clearOpenai" /> Remove saved OpenAI key
          </span>
        </label>

        <label>
          xAI key
          <input name="xaiKey" type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
        </label>
        <p className="note">{statusLine(settings.xaiConfigured, settings.xaiFromEnv, "xAI")}</p>
        <label className="checks">
          <span>
            <input type="checkbox" name="clearXai" /> Remove saved xAI key
          </span>
        </label>

        <label>
          Anthropic key
          <input name="anthropicKey" type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
        </label>
        <p className="note">{statusLine(settings.anthropicConfigured, settings.anthropicFromEnv, "Anthropic")}</p>
        <label className="checks">
          <span>
            <input type="checkbox" name="clearAnthropic" /> Remove saved Anthropic key
          </span>
        </label>

        <label>
          Google key
          <input name="googleKey" type="password" autoComplete="off" placeholder="Leave blank to keep the current key" />
        </label>
        <p className="note">{statusLine(settings.googleConfigured, settings.googleFromEnv, "Google")}</p>
        <label className="checks">
          <span>
            <input type="checkbox" name="clearGoogle" /> Remove saved Google key
          </span>
        </label>

        <div className="actions">
          <button className="button" type="submit">
            Save narrator settings
          </button>
        </div>
      </form>
    </main>
  );
}
