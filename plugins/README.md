# plugins/

The widget plugin system. Every plugin is a folder with a `manifest.json`:

```json
{
  "id": "my-widget",
  "name": "My widget",
  "description": "what it shows",
  "type": "text",
  "text": "Any text"
}
```

- `type: "text"` - the widget shows static text from the manifest.
- `type: "json-file"` with `"file": "data.json"` - the widget shows the JSON from a file in the plugin folder. Handy for scripts: cron or an external process writes the file, the panel displays it.
- `id` is optional (the folder name by default): latin letters, digits and `-`.

The server serves plugins at `/api/widgets` (together with the built-in widgets) and one plugin's data at `/api/widgets/<id>`. Plugins without their own React component are drawn by a shared template on the frontend.

The plugins folder is set with `PLUGINS_DIR` in `.env` (by default `plugins/` next to the server).

Related: provider spending on the home screen is read from `AGENT_PANEL_USAGE_FILE` (by default `~/usage/providers.json`):

```json
{
  "updatedAt": "2026-09-28T01:00:00Z",
  "providers": [
    { "id": "gemini", "name": "Gemini", "used": 12, "limit": 1500, "unit": "req/day", "note": "free tier" }
  ]
}
```
