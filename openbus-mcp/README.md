# openbus-mcp

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


An MCP (Model Context Protocol) server that wraps the [Open Bus Stride API](https://open-bus-stride-api.hasadna.org.il/docs) by [The Public Knowledge Workshop (Hasadna)](https://www.hasadna.org.il/). Provides AI agents with access to Israeli public transit data including planned and recorded stop arrivals, ride performance, routes, stops, timetables, vehicle locations, and transit agencies.

## Install

```bash
npx -y @skills-il/openbus-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "openbus": {
      "command": "npx",
      "args": ["-y", "@skills-il/openbus-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add openbus npx -- -y @skills-il/openbus-mcp
```

## Features

- 7 tools covering the core Open Bus Stride API endpoints
- Client-side rate limiting (1 request/second)
- No authentication required (free, open API)
- Formatted text output (not raw JSON)
- Zod schema validation on all inputs

## Tools

| Tool | Description |
|------|-------------|
| `get_stop_arrivals` | Arrivals at a stop by stop code for one date: planned GTFS schedule (default) or SIRI-recorded passages (`source: "actual"`, delayed about 2 to 3 days upstream) |
| `get_ride_performance` | Planned vs actual start time of each ride of a line over a date range |
| `search_routes` | Search planned GTFS routes by operator, line, name |
| `find_stops` | Find transit stops by stop code or exact city name |
| `get_route_timetable` | Planned stop-by-stop timetable of a line (`line_refs` required) on one date, optional time window |
| `get_vehicle_locations` | Near-live SIRI vehicle positions in a bounding box (default: last 30 minutes) |
| `list_agencies` | Israeli transit operators (Egged, Dan, etc.) |

### Dates and times

- All times in tool output are converted to Israel local time (Asia/Jerusalem) with their offset, e.g. `2026-11-29T18:00:00+02:00`.
- `get_stop_arrivals` and `get_route_timetable` take a `date` (YYYY-MM-DD, default today) plus optional `time_from` / `time_to` (HH:MM, Israel time). The server converts them to the timezone-qualified datetimes the Stride API requires. A window cannot cross midnight (Stride limits timetable windows to less than one day); make one call per date instead.
- `get_vehicle_locations` accepts ISO 8601 datetimes; a value without a timezone is read as Israel local time, and a bare date covers that whole day.

### Limitations

- `get_stop_arrivals` takes the stop `code` (printed on the sign and returned by `find_stops`). The GTFS stop `id` is reissued every day, so it is not accepted.
- `source: "actual"` needs `time_from` and a window of at most 3 hours (the upstream SIRI join is slow), and returns nothing for the last 2 to 3 days because upstream matches SIRI positions to stops in a delayed batch. The time shown is when the bus was recorded nearest the stop, an approximation of the actual arrival.
- `find_stops` city is an exact match on the GTFS city name: use `תל אביב יפו`, not `תל אביב`.
- `get_route_timetable` without `line_refs` is not offered: the upstream query times out.
- Upstream errors are returned with `isError: true` and a short message (Python tracebacks are stripped).

## Installation

### Claude Code

```bash
claude mcp add openbus npx -- -y @skills-il/openbus-mcp
```

### Claude Desktop

Add to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "openbus-mcp": {
      "command": "npx", "args": ["-y", "@skills-il/openbus-mcp"]
    }
  }
}
```

### Cursor

Add to your `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "openbus-mcp": {
      "command": "npx", "args": ["-y", "@skills-il/openbus-mcp"]
    }
  }
}
```

## Build from source

```bash
npm install
npm run build
```

## Example queries

- "Which buses are scheduled at stop 24068 between 18:00 and 19:00 today?"
- "Which buses actually passed stop 24068 between 08:00 and 09:00 three days ago?"
- "Compare planned and actual start times of line_ref 7020 last week."
- "Find bus stops in ירושלים."
- "List all transit agencies active today."
- "Show me real-time bus locations in Tel Aviv."

## API Reference

This server wraps the Open Bus Stride API. Full API documentation is available at:
https://open-bus-stride-api.hasadna.org.il/docs

## License

MIT
