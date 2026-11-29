# Israel Vehicle Registry MCP Server

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


MCP server for the Israeli Vehicle Registry (Ministry of Transport). Look up any vehicle by license plate, search by manufacturer or model, check roadworthiness test status, and get fleet statistics across 4.1M+ registered vehicles.

Data source: [data.gov.il](https://data.gov.il/) CKAN DataStore API. No API key required.

## Install

```bash
npx -y @skills-il/israel-vehicles-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "israel-vehicles": {
      "command": "npx",
      "args": ["-y", "@skills-il/israel-vehicles-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add israel-vehicles npx -- -y @skills-il/israel-vehicles-mcp
```

## Tools

| Tool | Description |
|------|-------------|
| `search_vehicle` | Look up a vehicle by license plate number |
| `search_by_model` | Search by manufacturer, commercial name, year, or fuel type (paginated, optional `exact_match`) |
| `count_vehicles` | Count vehicles by manufacturer, fuel type, year, color, or ownership (optional `exact_match`) |
| `get_test_status` | Check if a vehicle's annual roadworthiness test is current or expired |
| `list_manufacturers` | Discover manufacturer names as stored in the data, from a sample of up to 5,000 records (not exhaustive) |

## How filters match

The registry stores manufacturer names as brand plus plant country, for example `טויוטה יפן`, `טויוטה טורקיה`, `יונדאי ד. קורי` (values are cut at about 14 characters).

- **Manufacturer, commercial name, color**: whole-word, case-insensitive match by default. `טויוטה` matches every Toyota plant, `לבן` matches `שנהב לבן`, and `COROLLA` also matches `COROLLA CROSS`. Every word you pass must appear in the field. Partial words do not match (`טויו` returns 0). Pass `exact_match: true` to require the full stored value (`טויוטה יפן`).
- **Fuel type, ownership, year**: always exact.
  - Fuel values: `בנזין`, `דיזל`, `חשמל` (fully electric only), `חשמל/בנזין`, `חשמל/דיזל`, `גפמ"`.
  - Ownership values: `פרטי`, `חברה`, `ליסינג`, `השכרה`, `סוחר`.
- `count_vehicles` also shows a sample of the matched manufacturer/color values, so you can see what a word match covered.

Examples:

```json
{"name": "count_vehicles", "arguments": {"manufacturer": "טויוטה"}}
{"name": "count_vehicles", "arguments": {"fuel_type": "חשמל", "year": 2024}}
{"name": "search_by_model", "arguments": {"manufacturer": "יונדאי", "commercial_name": "i20", "year": 2020}}
```

### From source

```bash
git clone https://github.com/skills-il/mcps.git
cd mcps/israel-vehicles-mcp
npm install
npm run build
node dist/index.js
```

## API Details

- **Data source**: Israeli Vehicle Registry via data.gov.il DataStore API (dataset `private-and-commercial-vehicles`, metadata: https://data.gov.il/api/3/action/package_show?id=private-and-commercial-vehicles)
- **Records**: 4.1M+ private and commercial vehicles
- **Authentication**: None required
- **Rate limits**: Client-side throttling (200ms between requests)
- **Fields**: License plate, manufacturer, model, year, fuel type, color, safety rating, emissions group, test dates, chassis number, tire sizes, and more

## License

MIT
