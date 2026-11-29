/**
 * MCP tool definitions and handlers for the Israel Hiking Map API.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  searchPois,
  planRoute,
  getPoiDetails,
  getClosestPoint,
} from "./client.js";
import { itmToWgs84, wgs84ToItm } from "./itm.js";
import type {
  SearchResult,
  RoutingFeatureCollection,
  PoiFeature,
} from "./client.js";

// ---------------------------------------------------------------------------
// Formatters - turn raw API responses into readable text
// ---------------------------------------------------------------------------

function formatSearchResults(results: SearchResult[]): string {
  if (results.length === 0) {
    return "No results found.";
  }

  const lines: string[] = [`Found ${results.length} result(s):\n`];

  for (const r of results) {
    const iconLabel = r.icon.replace("icon-", "").replace(/-/g, " ");
    lines.push(`  ${r.title}`);
    lines.push(`    Display name: ${r.displayName}`);
    lines.push(`    Location: ${r.location.lat.toFixed(5)}, ${r.location.lng.toFixed(5)}`);
    lines.push(`    Type: ${iconLabel}`);
    lines.push(`    Source: ${r.source} | ID: ${r.id}`);
    if (r.hasExtraData) {
      lines.push(`    Has extra data: yes`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

function formatRoute(fc: RoutingFeatureCollection): string {
  if (!fc.features || fc.features.length === 0) {
    return "No route could be calculated.";
  }

  const feature = fc.features[0];
  const coords = feature.geometry.coordinates;
  const lines: string[] = [];

  // Basic route info
  const name = feature.properties?.Name ?? "Route";
  lines.push(`Route: ${name}\n`);

  // Distance calculation (haversine approximation)
  let totalDistanceKm = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lng1, lat1] = coords[i - 1];
    const [lng2, lat2] = coords[i];
    totalDistanceKm += haversineKm(lat1, lng1, lat2, lng2);
  }
  lines.push(`Total distance: ${totalDistanceKm.toFixed(2)} km`);
  lines.push(`Total points: ${coords.length}`);

  // Elevation profile
  const elevations = coords
    .map((c) => c[2])
    .filter((e) => e !== undefined && e !== null);
  if (elevations.length > 0) {
    const minElev = Math.min(...elevations);
    const maxElev = Math.max(...elevations);
    const startElev = elevations[0];
    const endElev = elevations[elevations.length - 1];

    let totalAscent = 0;
    let totalDescent = 0;
    for (let i = 1; i < elevations.length; i++) {
      const diff = elevations[i] - elevations[i - 1];
      if (diff > 0) totalAscent += diff;
      else totalDescent += Math.abs(diff);
    }

    lines.push(`\nElevation Profile:`);
    lines.push(`  Start: ${startElev.toFixed(0)} m`);
    lines.push(`  End: ${endElev.toFixed(0)} m`);
    lines.push(`  Min: ${minElev.toFixed(0)} m`);
    lines.push(`  Max: ${maxElev.toFixed(0)} m`);
    lines.push(`  Total ascent: ${totalAscent.toFixed(0)} m`);
    lines.push(`  Total descent: ${totalDescent.toFixed(0)} m`);
  }

  // Road types summary
  const roadDetails = feature.properties?.details?.road_class;
  if (roadDetails && roadDetails.length > 0) {
    lines.push(`\nRoad types along the route:`);
    const typeCounts = new Map<string, number>();
    for (const [start, end, roadType] of roadDetails) {
      const segmentPoints = end - start;
      typeCounts.set(
        roadType,
        (typeCounts.get(roadType) ?? 0) + segmentPoints
      );
    }
    const sorted = [...typeCounts.entries()].sort((a, b) => b[1] - a[1]);
    for (const [roadType, count] of sorted) {
      const pct = ((count / coords.length) * 100).toFixed(0);
      lines.push(`  ${roadType}: ${pct}%`);
    }
  }

  // Start and end coordinates
  const start = coords[0];
  const end = coords[coords.length - 1];
  lines.push(`\nStart: ${start[1].toFixed(5)}, ${start[0].toFixed(5)}`);
  lines.push(`End: ${end[1].toFixed(5)}, ${end[0].toFixed(5)}`);

  return lines.join("\n");
}

function formatPoiDetails(poi: PoiFeature): string {
  const props = poi.properties;
  const lines: string[] = [];

  // Extract names
  const name =
    (props["name:en"] as string) ??
    (props["name:he"] as string) ??
    (props["name"] as string) ??
    "Unknown";
  const hebrewName = (props["name:he"] as string) ?? "";

  lines.push(`${name}`);
  if (hebrewName && hebrewName !== name) {
    lines.push(`Hebrew: ${hebrewName}`);
  }
  lines.push("");

  // Location
  if (poi.geometry.type === "Point") {
    const coords = poi.geometry.coordinates as number[];
    lines.push(
      `Location: ${coords[1]?.toFixed(5)}, ${coords[0]?.toFixed(5)}`
    );
    if (coords[2] != null) {
      lines.push(`Elevation: ${coords[2].toFixed(0)} m`);
    }
  } else {
    // Lines and areas (trails, routes) carry a representative point here.
    const geo = props["poiGeolocation"] as { lat?: number; lon?: number } | undefined;
    if (typeof geo?.lat === "number" && typeof geo?.lon === "number") {
      lines.push(`Location (${poi.geometry.type}, representative point): ${geo.lat.toFixed(5)}, ${geo.lon.toFixed(5)}`);
    }
  }

  // POI metadata
  const category = props["poiCategory"] as string;
  const source = props["poiSource"] as string;
  const icon = (props["poiIcon"] as string)
    ?.replace("icon-", "")
    .replace(/-/g, " ");
  const poiId = props["poiId"] ?? props["identifier"];

  if (category) lines.push(`Category: ${category}`);
  if (source) lines.push(`Source: ${source}`);
  if (icon) lines.push(`Type: ${icon}`);
  if (poiId) lines.push(`ID: ${poiId}`);

  // Description
  const description = props["description"] as string;
  if (description) {
    lines.push(`\nDescription: ${description}`);
  }

  // Wikipedia
  const wikipedia = props["wikipedia"] as string;
  if (wikipedia) {
    lines.push(`Wikipedia: ${wikipedia}`);
  }

  // Wikidata
  const wikidata = props["wikidata"] as string;
  if (wikidata) {
    lines.push(`Wikidata: ${wikidata}`);
  }

  // Last modified
  const lastModified = props["poiLastModified"] as string;
  if (lastModified) {
    lines.push(`Last modified: ${lastModified}`);
  }

  // Available languages
  const languages = props["poiLanguages"] as string[];
  if (languages && languages.length > 0) {
    lines.push(`Available languages: ${languages.join(", ")}`);
  }

  // Websites
  const websiteKeys = Object.keys(props).filter((k) => k.startsWith("website"));
  for (const key of websiteKeys) {
    lines.push(`Website: ${props[key]}`);
  }

  // Image
  const image = props["image"] as string;
  if (image) {
    lines.push(`Image: ${image}`);
  }

  return lines.join("\n");
}

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/** Map link bases. The Israel Hiking Map site uses path routes /map/{zoom}/{lat}/{lng} (no #). */
const GOOGLE_MAPS_URL = "https://www.google.com/maps?q=";
const IHM_MAP_URL = "https://israelhiking.osm.org.il/map/";

/** Icons of the upstream "Routes" categories (GET /api/points/categories/Routes). */
const ROUTE_ICONS = new Set(["icon-hike", "icon-bike", "icon-four-by-four"]);

// ---------------------------------------------------------------------------
// Tool Registration
// ---------------------------------------------------------------------------

export function registerTools(server: McpServer): void {
  // 1. search_pois
  server.registerTool(
    "search_pois",
    {
      title: "Search Points of Interest",
      description:
        "Search for points of interest in Israel by name or keyword. " +
        "Returns locations of hiking trails, water sources, viewpoints, campgrounds, " +
        "historical sites, and more from OpenStreetMap and Wikidata. " +
        "Supports Hebrew and English search terms.",
      inputSchema: z.object({
        query: z
          .string()
          .describe(
            "Search term (Hebrew or English). Examples: 'Ein Gedi', 'water', 'viewpoint', 'parking'"
          ),
        language: z
          .enum(["he", "en"])
          .optional()
          .default("he")
          .describe("Language for results. Defaults to Hebrew (he)."),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ query, language }) => {
      try {
        const results = await searchPois(query, language ?? "he");
        const text = formatSearchResults(results);
        return { content: [{ type: "text", text }] };
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [{ type: "text", text: `Error searching POIs: ${msg}` }],
          isError: true,
        };
      }
    }
  );

  // 2. plan_route
  server.registerTool(
    "plan_route",
    {
      title: "Plan Hiking Route",
      description:
        "Plan a route between two geographic points in Israel. " +
        "Returns distance, elevation profile (ascent, descent, min/max), " +
        "and road type breakdown. Supports hiking, biking, and 4WD profiles. " +
        "Coordinates are in WGS84 (latitude, longitude).",
      inputSchema: z.object({
        from_lat: z.number().min(-90).max(90).describe("Start point latitude (WGS84)"),
        from_lng: z.number().min(-180).max(180).describe("Start point longitude (WGS84)"),
        to_lat: z.number().min(-90).max(90).describe("End point latitude (WGS84)"),
        to_lng: z.number().min(-180).max(180).describe("End point longitude (WGS84)"),
        route_type: z
          .enum(["Hike", "Bike", "4WD", "None"])
          .optional()
          .default("Hike")
          .describe(
            "Routing profile. 'Hike' for walking/hiking, 'Bike' for cycling, '4WD' for off-road driving, 'None' for straight line. Defaults to 'Hike'."
          ),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ from_lat, from_lng, to_lat, to_lng, route_type }) => {
      try {
        const result = await planRoute(
          from_lat,
          from_lng,
          to_lat,
          to_lng,
          route_type ?? "Hike"
        );
        const text = formatRoute(result);
        return { content: [{ type: "text", text }] };
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            { type: "text", text: `Error planning route: ${msg}` },
          ],
          isError: true,
        };
      }
    }
  );

  // 3. find_trails
  //
  // The upstream search (GET /api/search/{term}) is a name search only: it has
  // no category, type or bounding-box parameter (see /swagger/v1/swagger.json).
  // So this tool cannot find trails "near" an area. What it can do is keep only
  // results in the upstream "Routes" categories (GET /api/points/categories/Routes:
  // Hiking = icon-hike, Bicycle = icon-bike, 4x4 = icon-four-by-four) and rank
  // dedicated route records above single named OSM ways. Upstream also files
  // named OSM footways under Hiking, which is how city footpaths such as
  // "Ein Gedi, Herzliya" get icon-hike, so those are labelled, not hidden.
  server.registerTool(
    "find_trails",
    {
      title: "Find Trails by Name",
      description:
        "Search Israel Hiking Map for hiking, bike and 4x4 routes whose NAME matches the query " +
        "(a trail, stream/nahal, reserve or route name, Hebrew or English, e.g. 'נחל עמוד', 'Israel National Trail'). " +
        "Keeps only results in the upstream Routes categories and lists marked routes " +
        "(OSM route relations and hike sites from Nakeb, iNature, Jeepolog) before single named OSM path segments. " +
        "This is a name search, not a spatial one: it does not find trails around a region name such as 'Galilee' or 'Negev'. " +
        "Upstream returns at most 20 matches per query, and Hebrew-only sources (Nakeb, iNature) are usually matched only by Hebrew queries.",
      inputSchema: z
        .object({
          query: z
            .string()
            .min(1)
            .optional()
            .describe(
              "Trail, route, stream or site name to match. Examples: 'נחל דוד', 'Nahal Amud', 'Israel National Trail', 'שביל ישראל'."
            ),
          area: z
            .string()
            .min(1)
            .optional()
            .describe("Deprecated alias of `query`, kept for older clients. It is matched by name, not as a region."),
          language: z
            .enum(["he", "en"])
            .optional()
            .default("he")
            .describe("Language for result names. Defaults to Hebrew (he). Does not change which results match."),
        }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ query, area, language }) => {
      const term = (query ?? area ?? "").trim();
      if (!term) {
        return {
          content: [{ type: "text", text: "Provide `query` (a trail, route or site name)." }],
          isError: true,
        };
      }
      try {
        const results = await searchPois(term, language ?? "he");
        const routes = results.filter((r) => ROUTE_ICONS.has(r.icon));
        // OSM way = a single named path segment; anything else (OSM relation,
        // external hike sources) is a route record.
        const isSegment = (r: SearchResult) => r.source === "OSM" && r.id.startsWith("way_");
        const marked = routes.filter((r) => !isSegment(r));
        const segments = routes.filter(isSegment);

        if (routes.length === 0) {
          return {
            content: [
              {
                type: "text",
                text:
                  `No hiking, bike or 4x4 routes matched the name "${term}" (${results.length} non-route results were skipped). ` +
                  `This tool matches names only. Try the trail or stream name itself (often in Hebrew, e.g. "נחל ..."), ` +
                  `or use search_pois for places.`,
              },
            ],
          };
        }

        const parts: string[] = [`Routes matching "${term}":\n`];
        if (marked.length > 0) {
          parts.push(`Marked routes and hike pages (${marked.length}):\n`);
          parts.push(formatSearchResults(marked));
        }
        if (segments.length > 0) {
          parts.push(
            `Named OSM path segments (${segments.length}). These are single footways/paths that share the name; ` +
              `upstream files them under Hiking, and some are city footpaths, check the location:\n`
          );
          parts.push(formatSearchResults(segments));
        }
        return { content: [{ type: "text", text: parts.join("\n") }] };
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            { type: "text", text: `Error finding trails: ${msg}` },
          ],
          isError: true,
        };
      }
    }
  );

  // 4. get_poi_details
  server.registerTool(
    "get_poi_details",
    {
      title: "Get POI Details",
      description:
        "Get detailed information about a specific point of interest. " +
        "Requires the source and ID from a previous search result. " +
        "Returns names in multiple languages, location, elevation, category, " +
        "Wikipedia links, images, and more.",
      inputSchema: z.object({
        source: z
          .string()
          .describe(
            "The data source of the POI, copied from a search result. Values seen upstream: 'OSM' (OpenStreetMap), 'Wikidata', 'Nakeb', 'iNature', 'Jeepolog', 'Ascends'."
          ),
        id: z
          .string()
          .describe(
            "The unique identifier of the POI within its source. Example: 'node_29090735', 'Q1218'."
          ),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ source, id }) => {
      try {
        const poi = await getPoiDetails(source, id);
        const text = formatPoiDetails(poi);
        return { content: [{ type: "text", text }] };
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            { type: "text", text: `Error getting POI details: ${msg}` },
          ],
          isError: true,
        };
      }
    }
  );

  // 5. convert_coordinates
  server.registerTool(
    "convert_coordinates",
    {
      title: "Convert Coordinates",
      description:
        "Convert coordinates between Israel Transverse Mercator (ITM) and WGS84 systems. " +
        "ITM is the official coordinate system used in Israeli maps and surveys. " +
        "WGS84 is the global GPS standard (latitude/longitude).",
      inputSchema: z.object({
        direction: z
          .enum(["itm_to_wgs84", "wgs84_to_itm"])
          .describe("Conversion direction"),
        x: z
          .number()
          .describe(
            "For itm_to_wgs84: ITM Easting (X). For wgs84_to_itm: WGS84 Latitude (note: NOT longitude)"
          ),
        y: z
          .number()
          .describe(
            "For itm_to_wgs84: ITM Northing (Y). For wgs84_to_itm: WGS84 Longitude (note: NOT latitude)"
          ),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ direction, x, y }) => {
      try {
        let text: string;

        if (direction === "itm_to_wgs84") {
          const result = itmToWgs84(x, y);
          text = [
            "ITM to WGS84 Conversion:",
            `  Input (ITM): Easting=${x}, Northing=${y}`,
            `  Output (WGS84): Latitude=${result.lat.toFixed(6)}, Longitude=${result.lng.toFixed(6)}`,
            "",
            `Google Maps: ${GOOGLE_MAPS_URL}${result.lat.toFixed(6)},${result.lng.toFixed(6)}`,
            `Israel Hiking Map: ${IHM_MAP_URL}15/${result.lat.toFixed(5)}/${result.lng.toFixed(5)}`,
          ].join("\n");
        } else {
          const result = wgs84ToItm(x, y);
          text = [
            "WGS84 to ITM Conversion:",
            `  Input (WGS84): Latitude=${x}, Longitude=${y}`,
            `  Output (ITM): Easting=${result.easting.toFixed(2)}, Northing=${result.northing.toFixed(2)}`,
          ].join("\n");
        }

        return { content: [{ type: "text", text }] };
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            {
              type: "text",
              text: `Error converting coordinates: ${msg}`,
            },
          ],
          isError: true,
        };
      }
    }
  );
}
