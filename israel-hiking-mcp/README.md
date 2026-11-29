# israel-hiking-mcp

Part of [skills-il](https://github.com/skills-il): browse all Israeli MCP servers at [agentskills.co.il/mcp](https://agentskills.co.il/mcp).


An MCP (Model Context Protocol) server that wraps the [Israel Hiking Map](https://israelhiking.osm.org.il/) APIs, providing route planning, POI search, trail search by name, and coordinate conversion for Israel.

The Israel Hiking Map is an open-source project built on OpenStreetMap data, maintained by the Israeli hiking community.

## Install

```bash
npx -y @skills-il/israel-hiking-mcp
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "israel-hiking": {
      "command": "npx",
      "args": ["-y", "@skills-il/israel-hiking-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add israel-hiking npx -- -y @skills-il/israel-hiking-mcp
```

## Tools

### search_pois

Search for points of interest in Israel by name or keyword. Returns locations of hiking trails, water sources, viewpoints, campgrounds, historical sites, and more from OpenStreetMap and Wikidata. Supports Hebrew and English search terms.

**Parameters:**
- `query` (string, required) - Search term in Hebrew or English (e.g., "Ein Gedi", "water", "viewpoint")
- `language` (string, optional) - Language for results: "he" (default) or "en"

### plan_route

Plan a route between two geographic points in Israel. Returns distance, elevation profile (ascent, descent, min/max elevation), and road type breakdown.

**Parameters:**
- `from_lat` (number, required) - Start point latitude (WGS84)
- `from_lng` (number, required) - Start point longitude (WGS84)
- `to_lat` (number, required) - End point latitude (WGS84)
- `to_lng` (number, required) - End point longitude (WGS84)

Latitudes must be within -90..90 and longitudes within -180..180.
- `route_type` (string, optional) - Routing profile: "Hike" (default), "Bike", "4WD", or "None"

### find_trails

Search for hiking, bike and 4x4 routes by **name** (a trail, stream/nahal, reserve or route name). Results are limited to the upstream "Routes" categories (Hiking, Bicycle, 4x4). Marked routes (OSM route relations, and hike pages from Nakeb, iNature and Jeepolog) are listed first; single named OSM path segments are listed separately, since upstream files every named footway under Hiking and some of them are city footpaths (for example "Ein Gedi" in Herzliya).

This is a name search, not a spatial one. The upstream search API has no category, type or bounding-box filter, so a region name such as "Galilee" or "Golan" does not return the trails in that region. Hebrew-only sources (Nakeb, iNature) are usually matched only by Hebrew queries, and upstream returns at most 20 matches per query.

**Parameters:**
- `query` (string) - Trail, route or site name (e.g., "נחל דוד", "Nahal Amud", "Israel National Trail", "שביל ישראל")
- `area` (string, deprecated) - Alias of `query` kept for older clients; matched by name, not as a region
- `language` (string, optional) - Language for result names: "he" (default) or "en". Does not change which results match.

### get_poi_details

Get detailed information about a specific point of interest. Requires the source and ID from a previous search result. Returns multilingual names, location, elevation, category, Wikipedia links, images, and more.

**Parameters:**
- `source` (string, required) - Data source from a search result: "OSM", "Wikidata", "Nakeb", "iNature", "Jeepolog" or "Ascends"
- `id` (string, required) - Unique identifier within the source (e.g., "node_29090735", "Q1218")

### convert_coordinates

Convert coordinates between Israel Transverse Mercator (ITM, EPSG:2039) and WGS84 coordinate systems. ITM is the official Israeli coordinate system used in local maps and surveys. WGS84 is the global GPS standard. The conversion applies the full projection plus the EPSG:2039 7-parameter datum shift (Israel 1993 to WGS84); results agree with PROJ to well under a metre. The ITM to WGS84 result includes Google Maps and Israel Hiking Map links.

**Parameters:**
- `direction` (string, required) - "itm_to_wgs84" or "wgs84_to_itm"
- `x` (number, required) - For ITM to WGS84: Easting. For WGS84 to ITM: Latitude.
- `y` (number, required) - For ITM to WGS84: Northing. For WGS84 to ITM: Longitude.

## Local development

```bash
npm install
npm run build
```

See "## Install" above for the production install command and Claude Desktop / Claude Code configuration.

## API Source

All data comes from the [Israel Hiking Map](https://israelhiking.osm.org.il/) public API, which is built on [OpenStreetMap](https://www.openstreetmap.org/) data. The server implements client-side rate limiting (minimum 500ms between requests) and request timeouts to be respectful to the open-source infrastructure.

## License

MIT
