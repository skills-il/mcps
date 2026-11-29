import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { fetchApi, isApiError, summarizeErrorBody } from "./client.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: true,
} as const;

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const dateSchema = z.string().regex(dateRegex, "Date must be YYYY-MM-DD format");

function formatError(err: unknown): string {
  if (isApiError(err)) {
    return `Open Bus Stride API error ${err.status} (${err.statusText}): ${summarizeErrorBody(err.body)}`;
  }
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return "Error: the Open Bus Stride API did not answer in time. Narrow the time window or add filters and try again.";
    }
    return `Error: ${err.message}`;
  }
  return `Unknown error: ${String(err)}`;
}

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

function errorResult(text: string): ToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

// ---------------------------------------------------------------------------
// Time helpers (Asia/Jerusalem)
// ---------------------------------------------------------------------------

const TZ = "Asia/Jerusalem";
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const timeSchema = z.string().regex(timeRegex, "Time must be HH:MM (24h, Israel local time)");

/** Offset of Asia/Jerusalem from UTC, in minutes, at the given instant. */
function jerusalemOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    timeZoneName: "longOffset",
  }).formatToParts(new Date(utcMs));
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT+00:00";
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!m) return 0;
  const sign = m[1] === "-" ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

function fmtOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** Format a UTC instant as an ISO datetime in Israel local time with its offset. */
function toJerusalemIso(utcMs: number): string {
  const off = jerusalemOffsetMinutes(utcMs);
  const local = new Date(utcMs + off * 60_000).toISOString().slice(0, 19);
  return `${local}${fmtOffset(off)}`;
}

/** Convert an Israel local date + time to a UTC instant (handles DST). */
function jerusalemLocalToUtcMs(date: string, time: string): number {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi, sec] = time.split(":").map(Number);
  const naive = Date.UTC(y, mo - 1, d, h, mi, sec ?? 0);
  let utc = naive - jerusalemOffsetMinutes(naive) * 60_000;
  utc = naive - jerusalemOffsetMinutes(utc) * 60_000;
  return utc;
}

function todayInJerusalem(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

/**
 * Build an ISO datetime window (with Israel offset) for one local date.
 * The window always stays inside a single day, so it is shorter than 24h,
 * which the Stride API requires for route_timetable.
 */
function buildDayWindow(
  date: string | undefined,
  timeFrom: string | undefined,
  timeTo: string | undefined,
  maxHours?: number
): { from: string; to: string; date: string } | { error: string } {
  const day = date ?? todayInJerusalem();
  const fromT = timeFrom ?? "00:00";
  const toT = timeTo ?? "23:59:59";
  const fromMs = jerusalemLocalToUtcMs(day, fromT.length === 5 ? `${fromT}:00` : fromT);
  const toMs = jerusalemLocalToUtcMs(day, toT.length === 5 ? `${toT}:00` : toT);
  if (!(toMs > fromMs)) {
    return { error: `time_to (${toT}) must be later than time_from (${fromT}) on ${day}. To cover a window past midnight, make two calls, one per date.` };
  }
  if (maxHours !== undefined && toMs - fromMs > maxHours * 3_600_000) {
    return { error: `The time window ${fromT}-${toT} is longer than ${maxHours} hours, which this query cannot serve without timing out. Pass time_from and time_to at most ${maxHours} hours apart.` };
  }
  return { from: toJerusalemIso(fromMs), to: toJerusalemIso(toMs), date: day };
}

/**
 * Normalize a user datetime for the Stride API, which rejects date-only values
 * and datetimes without a timezone. Date-only becomes start or end of that
 * Israel local day; a naive datetime is read as Israel local time.
 */
function normalizeDatetime(value: string, edge: "start" | "end"): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return toJerusalemIso(jerusalemLocalToUtcMs(value, edge === "start" ? "00:00:00" : "23:59:59"));
  }
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(value);
  if (!m) return null;
  if (m[4]) {
    const ms = Date.parse(value.replace(" ", "T"));
    return Number.isNaN(ms) ? null : toJerusalemIso(ms);
  }
  const t = m[2].length === 5 ? `${m[2]}:00` : m[2];
  return toJerusalemIso(jerusalemLocalToUtcMs(m[1], t));
}

const isoUtcRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(\+00:00|Z)$/;

/** Recursively rewrite UTC timestamps in API results to Israel local time. */
function localizeTimes(value: unknown): unknown {
  if (typeof value === "string" && isoUtcRegex.test(value)) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? value : toJerusalemIso(ms);
  }
  if (Array.isArray(value)) return value.map(localizeTimes);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, localizeTimes(v)])
    );
  }
  return value;
}

/** "HH:MM" in Israel local time for a Stride UTC timestamp. */
function hhmm(iso: unknown): string {
  if (typeof iso !== "string") return "??:??";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return String(iso);
  return toJerusalemIso(ms).slice(11, 16);
}

function formatRecord(record: Record<string, unknown>, indent = ""): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "object" && !Array.isArray(value)) {
      lines.push(`${indent}${key}:`);
      lines.push(formatRecord(value as Record<string, unknown>, indent + "  "));
    } else if (Array.isArray(value)) {
      lines.push(`${indent}${key}: [${value.join(", ")}]`);
    } else {
      lines.push(`${indent}${key}: ${value}`);
    }
  }
  return lines.join("\n");
}

function formatResults(data: unknown, entityName: string): string {
  if (Array.isArray(data)) {
    if (data.length === 0) {
      return `No ${entityName} found matching your query.`;
    }
    const plural = entityName.endsWith("y") ? `${entityName.slice(0, -1)}ies` : `${entityName}s`;
    const header = `Found ${data.length} ${data.length === 1 ? entityName : plural}:\n`;
    const entries = data.map((item: unknown, i: number) => {
      if (typeof item === "object" && item !== null) {
        return `--- ${entityName} ${i + 1} ---\n${formatRecord(item as Record<string, unknown>)}`;
      }
      return `${i + 1}. ${String(item)}`;
    });
    return header + entries.join("\n\n");
  }
  if (typeof data === "object" && data !== null) {
    return formatRecord(data as Record<string, unknown>);
  }
  return String(data);
}

async function handleToolCall(
  path: string,
  params: Record<string, string | number | boolean | undefined>,
  entityName: string,
  note?: string
): Promise<ToolResult> {
  try {
    const data = localizeTimes(await fetchApi(path, params));
    const text = formatResults(data, entityName);
    return { content: [{ type: "text", text: note ? `${note}\n\n${text}` : text }] };
  } catch (err) {
    return errorResult(formatError(err));
  }
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

const limitSchema = z.number().int().min(1).max(1000).default(50).describe("Max results to return (default 50, max 1000)");
const offsetSchema = z.number().int().min(0).default(0).describe("Number of results to skip for pagination");

/** SIRI-to-stop matching runs in a delayed batch upstream; recent days come back empty. */
const ACTUAL_ARRIVALS_MAX_HOURS = 3;

interface GtfsStop {
  lat: number;
  lon: number;
  name?: string;
  city?: string;
  date?: string;
}

export function registerTools(server: McpServer): void {
  // 1. get_stop_arrivals
  server.tool(
    "get_stop_arrivals",
    "Get bus arrivals at a stop for one date, by the stop code printed on the stop sign (find it with find_stops). " +
      "source='planned' (default) returns the GTFS timetable: every scheduled arrival with line number, operator and destination. " +
      "source='actual' returns SIRI-recorded passages (the time a bus was observed nearest the stop), which the upstream pipeline only matches to stops after about 2 to 3 days, so use a past date and a window of at most 3 hours. " +
      "Times are Israel local time.",
    {
      stop_code: z.number().int().describe("Stop code from the stop sign / find_stops `code` field (e.g. 24068). Not the GTFS `id`, which changes every day."),
      date: dateSchema.optional().describe("Israel local date (YYYY-MM-DD). Default: today."),
      time_from: timeSchema.optional().describe("Start of window, Israel local time HH:MM (default 00:00)"),
      time_to: timeSchema.optional().describe("End of window, Israel local time HH:MM (default 23:59:59). Must be on the same date; windows cannot cross midnight."),
      source: z.enum(["planned", "actual"]).default("planned").describe("'planned' = GTFS schedule (default), 'actual' = SIRI-observed passages (delayed about 2 to 3 days)"),
      limit: limitSchema,
      offset: offsetSchema,
    },
    TOOL_ANNOTATIONS,
    async ({ stop_code, date, time_from, time_to, source, limit, offset }) => {
      try {
        if (source === "planned") {
          const w = buildDayWindow(date, time_from, time_to);
          if ("error" in w) return errorResult(w.error);
          const rows = (await fetchApi("/gtfs_ride_stops/list", {
            gtfs_stop__code: stop_code,
            arrival_time_from: w.from,
            arrival_time_to: w.to,
            order_by: "arrival_time asc",
            limit,
            offset,
          })) as Array<Record<string, unknown>>;
          if (rows.length === 0) {
            return { content: [{ type: "text", text: `No planned arrivals at stop code ${stop_code} between ${w.from} and ${w.to}. Check the code with find_stops; GTFS covers today and past dates only.` }] };
          }
          const first = rows[0];
          const lines = [
            `Planned arrivals at stop ${stop_code} (${first.gtfs_stop__name ?? ""}, ${first.gtfs_stop__city ?? ""}) on ${w.date}, ${w.from.slice(11, 16)} to ${w.to.slice(11, 16)} Israel time. ${rows.length} result(s)${rows.length === limit ? `, more may exist (use offset=${offset + limit})` : ""}:`,
            "",
            ...rows.map(
              (r) =>
                `${hhmm(r.arrival_time)}  line ${r.gtfs_route__route_short_name ?? "?"} (${r.gtfs_route__agency_name ?? "?"}), line_ref ${r.gtfs_route__line_ref ?? "?"}, to: ${String(r.gtfs_route__route_long_name ?? "").split("<->")[1] ?? r.gtfs_route__route_long_name ?? "?"}, gtfs_ride_id ${r.gtfs_ride_id}`
            ),
          ];
          return { content: [{ type: "text", text: lines.join("\n") }] };
        }

        // source === "actual"
        if (!time_from) {
          return errorResult(`source='actual' needs time_from (and optionally time_to, at most ${ACTUAL_ARRIVALS_MAX_HOURS} hours later). Without a narrow window the Stride SIRI query times out.`);
        }
        const fromParts = time_from.split(":").map(Number);
        // Default window is one hour, clamped to the end of the day (23:59:59).
        const defaultTo = fromParts[0] + 1 > 23
          ? "23:59:59"
          : `${String(fromParts[0] + 1).padStart(2, "0")}:${String(fromParts[1] ?? 0).padStart(2, "0")}`;
        const w = buildDayWindow(date, time_from, time_to ?? defaultTo, ACTUAL_ARRIVALS_MAX_HOURS);
        if ("error" in w) return errorResult(w.error);

        const stops = (await fetchApi("/gtfs_stops/list", {
          code: stop_code,
          order_by: "date desc",
          limit: 1,
        })) as GtfsStop[];
        if (stops.length === 0) {
          return errorResult(`Stop code ${stop_code} was not found in GTFS. Check it with find_stops.`);
        }
        const stop = stops[0];
        // ~55m box around the stop; rows are then filtered to this exact stop code.
        const d = 0.0005;
        const rows = (await fetchApi("/siri_ride_stops/list", {
          gtfs_stop__lat__greater_or_equal: stop.lat - d,
          gtfs_stop__lat__lower_or_equal: stop.lat + d,
          gtfs_stop__lon__greater_or_equal: stop.lon - d,
          gtfs_stop__lon__lower_or_equal: stop.lon + d,
          siri_vehicle_location__recorded_at_time_from: w.from,
          siri_vehicle_location__recorded_at_time_to: w.to,
          limit: 1000,
        })) as Array<Record<string, unknown>>;
        const matched = rows
          .filter((r) => Number(r.siri_stop__code) === stop_code || Number(r.gtfs_stop__code) === stop_code)
          .sort((a, b) =>
            String(a.nearest_siri_vehicle_location__recorded_at_time).localeCompare(
              String(b.nearest_siri_vehicle_location__recorded_at_time)
            )
          );
        const page = matched.slice(offset, offset + limit);
        if (page.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No SIRI-observed passages at stop ${stop_code} (${stop.name ?? ""}) between ${w.from} and ${w.to}. ` +
                  "Upstream matches SIRI positions to stops in a delayed batch (about 2 to 3 days), so recent dates are usually empty. Try a date at least 3 days ago, or use source='planned'.",
              },
            ],
          };
        }
        const lines = [
          `SIRI-observed passages at stop ${stop_code} (${stop.name ?? ""}, ${stop.city ?? ""}) on ${w.date}, ${w.from.slice(11, 16)} to ${w.to.slice(11, 16)} Israel time. Showing ${page.length} of ${matched.length}. ` +
            "Time = when the bus was recorded nearest the stop (distance in meters); it approximates the actual arrival.",
          "",
          ...page.map((r) => {
            const planned = r.gtfs_ride_stop__arrival_time ? `, planned ${hhmm(r.gtfs_ride_stop__arrival_time)}` : "";
            return `${hhmm(r.nearest_siri_vehicle_location__recorded_at_time)}  line ${r.gtfs_route__route_short_name ?? "?"} (${r.gtfs_route__agency_name ?? "?"}), ${r.nearest_siri_vehicle_location__distance_from_siri_ride_stop_meters ?? "?"}m from stop, ride scheduled start ${hhmm(r.siri_ride__scheduled_start_time)}${planned}, vehicle ${r.siri_ride__vehicle_ref ?? "?"}`;
          }),
        ];
        return { content: [{ type: "text", text: lines.join("\n") }] };
      } catch (err) {
        return errorResult(formatError(err));
      }
    }
  );

  // 2. get_ride_performance
  server.tool(
    "get_ride_performance",
    "Compare planned vs actual ride execution for a specific operator and line over a date range. Returns each planned ride with its planned and actual start time (actual is empty when no SIRI ride was matched). Times are Israel local time.",
    {
      date_from: dateSchema.describe("Start date (YYYY-MM-DD)"),
      date_to: dateSchema.describe("End date (YYYY-MM-DD)"),
      operator_ref: z.number().int().describe("Operator reference ID (e.g., 3 for Egged)"),
      line_ref: z.number().int().describe("Line reference ID (from search_routes)"),
      limit: limitSchema,
      offset: offsetSchema,
    },
    TOOL_ANNOTATIONS,
    async ({ date_from, date_to, operator_ref, line_ref, limit, offset }) => {
      return handleToolCall(
        "/rides_execution/list",
        { date_from, date_to, operator_ref, line_ref, limit, offset },
        "ride"
      );
    }
  );

  // 3. search_routes
  server.tool(
    "search_routes",
    "Search planned GTFS routes by operator, line number, name, agency, or type. Returns route metadata including line_ref (needed by get_route_timetable and get_ride_performance), short name, long name, and direction.",
    {
      date_from: dateSchema.optional().describe("Filter routes active from this date (YYYY-MM-DD)"),
      date_to: dateSchema.optional().describe("Filter routes active until this date (YYYY-MM-DD)"),
      line_refs: z.string().optional().describe("Comma-separated line reference IDs"),
      operator_refs: z.string().optional().describe("Comma-separated operator reference IDs"),
      route_short_name: z.string().optional().describe("Exact route short name (e.g., '480')"),
      route_long_name_contains: z.string().optional().describe("Substring to search in route long name"),
      agency_name: z.string().optional().describe("Exact agency name (e.g., 'אגד', 'דן')"),
      route_type: z.number().int().optional().describe("GTFS route type (3=bus, 2=rail, etc.)"),
      route_direction: z.number().int().optional().describe("Route direction"),
      order_by: z.string().optional().describe("Order, e.g. 'date desc'"),
      limit: limitSchema,
      offset: offsetSchema,
    },
    TOOL_ANNOTATIONS,
    async (params) => {
      return handleToolCall("/gtfs_routes/list", params, "route");
    }
  );

  // 4. find_stops
  server.tool(
    "find_stops",
    "Find bus and transit stops by stop code or exact city name. Returns stop name, location, `code` (the number on the stop sign, stable) and GTFS `id` (changes every day). Pass a date range (e.g. today) to avoid one row per day per stop.",
    {
      date_from: dateSchema.optional().describe("Filter stops active from this date (YYYY-MM-DD)"),
      date_to: dateSchema.optional().describe("Filter stops active until this date (YYYY-MM-DD)"),
      code: z.number().int().optional().describe("Stop code (integer, printed on the stop sign)"),
      city: z.string().optional().describe("Exact GTFS city name, e.g. 'תל אביב יפו' (not 'תל אביב'), 'ירושלים', 'חיפה'. Partial names return nothing."),
      limit: limitSchema,
      offset: offsetSchema,
    },
    TOOL_ANNOTATIONS,
    async (params) => {
      return handleToolCall("/gtfs_stops/list", params, "stop");
    }
  );

  // 5. get_route_timetable
  server.tool(
    "get_route_timetable",
    "Get the planned (GTFS) stop-by-stop timetable of a line on one date: each stop with its planned arrival time and the ride it belongs to. Requires line_refs (from search_routes). The upstream API limits the window to less than one day, so the window always stays within the given date. Times are Israel local time.",
    {
      line_refs: z.string().min(1).describe("Comma-separated line reference IDs (from search_routes `line_ref`)"),
      date: dateSchema.optional().describe("Israel local date (YYYY-MM-DD). Default: today."),
      time_from: timeSchema.optional().describe("Earliest ride start time, Israel local HH:MM (default 00:00)"),
      time_to: timeSchema.optional().describe("Latest ride start time, Israel local HH:MM (default 23:59:59). Same date only."),
      limit: limitSchema,
      offset: offsetSchema,
    },
    TOOL_ANNOTATIONS,
    async ({ line_refs, date, time_from, time_to, limit, offset }) => {
      const w = buildDayWindow(date, time_from, time_to);
      if ("error" in w) return errorResult(w.error);
      return handleToolCall(
        "/route_timetable/list",
        {
          line_refs,
          planned_start_time_date_from: w.from,
          planned_start_time_date_to: w.to,
          limit,
          offset,
        },
        "timetable entry",
        `Rides of line_refs ${line_refs} starting between ${w.from} and ${w.to}:`
      );
    }
  );

  // 6. get_vehicle_locations
  server.tool(
    "get_vehicle_locations",
    "Get SIRI vehicle positions within a bounding box and time range (data is near-live, typically 20 to 30 minutes behind). Defaults to the last 30 minutes when no time is given. Times are Israel local time.",
    {
      lat_min: z.number().optional().describe("Minimum latitude of bounding box"),
      lat_max: z.number().optional().describe("Maximum latitude of bounding box"),
      lon_min: z.number().optional().describe("Minimum longitude of bounding box"),
      lon_max: z.number().optional().describe("Maximum longitude of bounding box"),
      recorded_at_time_from: z.string().optional().describe("Start of window: ISO 8601 datetime (no timezone = Israel local time) or YYYY-MM-DD. Default: 30 minutes ago."),
      recorded_at_time_to: z.string().optional().describe("End of window: ISO 8601 datetime (no timezone = Israel local time) or YYYY-MM-DD. Default: now."),
      siri_routes__line_ref: z.number().int().optional().describe("SIRI line reference ID to filter by"),
      siri_routes__operator_ref: z.number().int().optional().describe("SIRI operator reference ID to filter by"),
      limit: limitSchema,
      offset: offsetSchema,
    },
    TOOL_ANNOTATIONS,
    async (p) => {
      let from: string | null;
      let to: string | null;
      if (!p.recorded_at_time_from && !p.recorded_at_time_to) {
        const now = Date.now();
        from = toJerusalemIso(now - 30 * 60_000);
        to = toJerusalemIso(now);
      } else {
        from = p.recorded_at_time_from ? normalizeDatetime(p.recorded_at_time_from, "start") : null;
        to = p.recorded_at_time_to ? normalizeDatetime(p.recorded_at_time_to, "end") : null;
        if (p.recorded_at_time_from && !from) return errorResult(`recorded_at_time_from "${p.recorded_at_time_from}" is not a valid ISO 8601 datetime or YYYY-MM-DD date.`);
        if (p.recorded_at_time_to && !to) return errorResult(`recorded_at_time_to "${p.recorded_at_time_to}" is not a valid ISO 8601 datetime or YYYY-MM-DD date.`);
      }
      return handleToolCall(
        "/siri_vehicle_locations/list",
        {
          lat__greater_or_equal: p.lat_min,
          lat__lower_or_equal: p.lat_max,
          lon__greater_or_equal: p.lon_min,
          lon__lower_or_equal: p.lon_max,
          recorded_at_time_from: from ?? undefined,
          recorded_at_time_to: to ?? undefined,
          siri_routes__line_ref: p.siri_routes__line_ref,
          siri_routes__operator_ref: p.siri_routes__operator_ref,
          limit: p.limit,
          offset: p.offset,
        },
        "vehicle location",
        `Vehicle positions recorded between ${from ?? "(open)"} and ${to ?? "(open)"}:`
      );
    }
  );

  // 7. list_agencies
  server.tool(
    "list_agencies",
    "List Israeli transit operators/agencies (e.g., Egged, Dan, Metropoline). Filter by date range to see which agencies were active.",
    {
      date_from: dateSchema.optional().describe("Filter agencies active from this date (YYYY-MM-DD)"),
      date_to: dateSchema.optional().describe("Filter agencies active until this date (YYYY-MM-DD)"),
      limit: limitSchema,
      offset: offsetSchema,
    },
    TOOL_ANNOTATIONS,
    async (params) => {
      return handleToolCall("/gtfs_agencies/list", params, "agency");
    }
  );
}
