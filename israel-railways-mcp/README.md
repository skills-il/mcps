# Israel Railways MCP

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


MCP server for Israel Railways (Rakevet Israel) train schedules, real-time data, and station information. Search routes between any of 68 stations, check platforms, occupancy, and service disruptions.

No API key required.

## Install

```bash
npx -y @skills-il/israel-railways-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "israel-railways": {
      "command": "npx",
      "args": ["-y", "@skills-il/israel-railways-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add israel-railways npx -- -y @skills-il/israel-railways-mcp
```

## Tools

| Tool | Description |
|------|-------------|
| `search_routes` | Search train routes between two stations with times, platforms, transfers, and occupancy |
| `list_stations` | List all 68 stations with Hebrew/English names and IDs. Optional name filter |
| `get_service_updates` | Current announcements published by Israel Railways (timetable changes, special trains, shuttles, refunds). Optional `language` (`en`/`he`) and `station` filter |

## Local development

```bash
git clone https://github.com/skills-il/mcps.git
cd mcps/israel-railways-mcp
npm install
npm run build
```

Then point your MCP config at the build:

```json
{
  "mcpServers": {
    "israel-railways": {
      "command": "node",
      "args": ["/path/to/mcps/israel-railways-mcp/dist/index.js"]
    }
  }
}
```

## API

Uses the Israel Railways API at `rail-api.rail.co.il` (same endpoints that power the official rail.co.il website): `rjpa/api/v1/timetable/searchTrain` for routes and `common/api/v1/railupdates` for service updates. Supports fuzzy station name matching in Hebrew and English ("Beer Sheva" and "Be'er Sheva" both work; a bare "Jerusalem" means Yitzhak Navon).

All times are Israel local time exactly as the railway publishes them, regardless of the timezone of the machine running the server.

## Limitations

- `get_service_updates` returns the railway's announcement board, not live per-train delays or cancellations.
- The public web API key is built in. If Israel Railways rotates it, set `ISRAEL_RAILWAYS_API_KEY`.
- `occupancy` is `null` when the railway does not publish a load prediction for that train.

## Examples

**"When is the next train from Tel Aviv to Haifa?"**
Calls `search_routes` with `from: "Tel Aviv"`, `to: "Haifa"`, today's date.

**"Find trains from Jerusalem to Ben Gurion Airport at 6am"**
Calls `search_routes` with `from: "Jerusalem"`, `to: "Ben Gurion Airport"`, `hour: "06:00"`.

**"Are there any Israel Railways service announcements?"**
Calls `get_service_updates`.

**"Is anything special happening at Tel Aviv University station?" (in Hebrew)**
Calls `get_service_updates` with `station: "3600"`, `language: "he"`.

**"Which stations are in the Haifa area?"**
Calls `list_stations` with `filter: "Haifa"`.

## License

MIT
