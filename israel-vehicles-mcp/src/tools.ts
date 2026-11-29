/**
 * Tool definitions and handlers for the Israel Vehicle Registry MCP server.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  datastoreSearch,
  type DataStoreRecord,
} from "./client.js";

const CHARACTER_LIMIT = 25_000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatVehicle(rec: DataStoreRecord): string {
  const lines: string[] = [];
  lines.push(`## ${rec.kinuy_mishari || rec.degem_nm} (${rec.mispar_rechev})`);
  lines.push(`- **Manufacturer**: ${rec.tozeret_nm}`);
  lines.push(`- **Model code**: ${rec.degem_nm}`);
  if (rec.kinuy_mishari) lines.push(`- **Commercial name**: ${rec.kinuy_mishari}`);
  lines.push(`- **Year**: ${rec.shnat_yitzur}`);
  lines.push(`- **Fuel**: ${rec.sug_delek_nm}`);
  lines.push(`- **Color**: ${rec.tzeva_rechev}`);
  lines.push(`- **Ownership**: ${rec.baalut}`);
  lines.push(`- **Trim**: ${rec.ramat_gimur}`);
  lines.push(`- **Safety level**: ${rec.ramat_eivzur_betihuty}`);
  lines.push(`- **Emissions group**: ${rec.kvutzat_zihum}`);
  lines.push(`- **Engine**: ${rec.degem_manoa}`);
  lines.push(`- **Front tires**: ${rec.zmig_kidmi}`);
  lines.push(`- **Rear tires**: ${rec.zmig_ahori}`);
  lines.push(`- **Chassis (VIN)**: ${rec.misgeret}`);
  lines.push(`- **First registered**: ${rec.moed_aliya_lakvish}`);
  lines.push(`- **Last test**: ${rec.mivchan_acharon_dt}`);
  lines.push(`- **Test valid until**: ${rec.tokef_dt}`);
  return lines.join("\n");
}

/**
 * Build CKAN datastore_search params from user criteria.
 *
 * Free-text name fields (manufacturer, commercial name, color) are stored as
 * compound values such as "טויוטה יפן" or "שנהב לבן", so an exact `filters`
 * match on "טויוטה" returns 0. Those go into a field-specific full-text `q`
 * (whole-word match: every word the user typed must appear in that field)
 * unless exactMatch is set. Enumerated fields (fuel type, ownership, year)
 * always use exact `filters`, because a word match would widen them (e.g.
 * "חשמל" would also match "חשמל/בנזין" plug-in hybrids).
 */
function buildQuery(
  textCriteria: Record<string, string | undefined>,
  exactCriteria: Record<string, string | number | undefined>,
  exactMatch: boolean
): {
  filters?: Record<string, unknown>;
  q?: Record<string, string>;
  description: string[];
} {
  const filters: Record<string, unknown> = {};
  const q: Record<string, string> = {};
  const description: string[] = [];
  for (const [field, raw] of Object.entries(textCriteria)) {
    const value = raw?.trim();
    if (!value) continue;
    if (exactMatch) {
      filters[field] = value;
      description.push(`${field} = "${value}"`);
    } else {
      q[field] = value;
      description.push(`${field} contains word(s) "${value}"`);
    }
  }
  for (const [field, value] of Object.entries(exactCriteria)) {
    if (value === undefined || value === "") continue;
    filters[field] = value;
    description.push(`${field} = ${JSON.stringify(value)}`);
  }
  return {
    filters: Object.keys(filters).length ? filters : undefined,
    q: Object.keys(q).length ? q : undefined,
    description,
  };
}

/** Summarize which distinct values of the given fields appear in records. */
function matchedValues(
  records: DataStoreRecord[],
  fields: string[]
): string[] {
  const out: string[] = [];
  for (const field of fields) {
    const counts = new Map<string, number>();
    for (const rec of records) {
      const v = String(rec[field] ?? "").trim();
      if (v) counts.set(v, (counts.get(v) || 0) + 1);
    }
    if (counts.size === 0) continue;
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([v]) => v);
    out.push(
      `- ${field}: ${top.join(", ")}${counts.size > 15 ? `, and ${counts.size - 15} more` : ""}`
    );
  }
  return out;
}

const MATCH_NOTE =
  "Manufacturer, commercial name and color are matched by whole word (case-insensitive): " +
  "'טויוטה' matches 'טויוטה יפן', 'טויוטה טורקיה' and every other Toyota plant, and 'COROLLA' also matches 'COROLLA CROSS'. " +
  "Set exact_match=true to require the full stored value instead.";

const FUEL_VALUES = "בנזין, דיזל, חשמל, חשמל/בנזין, חשמל/דיזל, גפמ\"";
const OWNERSHIP_VALUES = "פרטי, חברה, ליסינג, השכרה, סוחר";

const ExactMatchSchema = z
  .boolean()
  .default(false)
  .describe(
    "If true, manufacturer/commercial_name/color must equal the full stored value (e.g. 'טויוטה יפן'). Default false: whole-word match."
  );

function truncate(text: string): string {
  if (text.length <= CHARACTER_LIMIT) return text;
  return (
    text.slice(0, CHARACTER_LIMIT) +
    "\n\n---\n*Response truncated. Use filters or pagination to see more results.*"
  );
}

// ---------------------------------------------------------------------------
// Tool: search_vehicle
// ---------------------------------------------------------------------------

const SearchVehicleSchema = z
  .object({
    plate_number: z
      .coerce.string()
      .regex(/^\d{5,8}$/, "Plate number must be 5-8 digits")
      .describe("Israeli license plate number (mispar rechev), e.g. 1234567"),
  })
  .strict();

// ---------------------------------------------------------------------------
// Tool: search_by_model
// ---------------------------------------------------------------------------

const SearchByModelSchema = z
  .object({
    manufacturer: z
      .string()
      .optional()
      .describe(
        "Manufacturer name in Hebrew (tozeret_nm), e.g. 'טויוטה', 'יונדאי'. Whole-word match by default; stored values include the plant country, e.g. 'טויוטה יפן'."
      ),
    commercial_name: z
      .string()
      .optional()
      .describe(
        "Commercial model name (kinuy_mishari), e.g. 'COROLLA', 'i20'. Whole-word, case-insensitive match by default."
      ),
    year: z
      .number()
      .int()
      .optional()
      .describe("Year of manufacture (shnat_yitzur)"),
    fuel_type: z
      .string()
      .optional()
      .describe(
        `Fuel type in Hebrew (sug_delek_nm), exact value. Values in the data: ${FUEL_VALUES}. 'חשמל' is fully electric only.`
      ),
    exact_match: ExactMatchSchema,
    limit: z.number().int().min(1).max(100).default(20).describe("Max results"),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe("Pagination offset"),
  })
  .strict();

// ---------------------------------------------------------------------------
// Tool: count_vehicles
// ---------------------------------------------------------------------------

const CountVehiclesSchema = z
  .object({
    manufacturer: z
      .string()
      .optional()
      .describe(
        "Manufacturer name in Hebrew, e.g. 'טויוטה'. Whole-word match by default, so 'טויוטה' counts every Toyota plant ('טויוטה יפן', 'טויוטה טורקיה', ...)."
      ),
    fuel_type: z
      .string()
      .optional()
      .describe(
        `Fuel type in Hebrew, exact value. Values in the data: ${FUEL_VALUES}. 'חשמל' is fully electric only.`
      ),
    year: z
      .number()
      .int()
      .optional()
      .describe("Year of manufacture"),
    color: z
      .string()
      .optional()
      .describe(
        "Vehicle color in Hebrew, e.g. 'לבן', 'שחור'. Whole-word match by default ('לבן' matches 'שנהב לבן', 'שחור' matches 'שחור מטלי')."
      ),
    ownership: z
      .string()
      .optional()
      .describe(`Ownership type in Hebrew, exact value. Values in the data: ${OWNERSHIP_VALUES}.`),
    exact_match: ExactMatchSchema,
  })
  .strict();

// ---------------------------------------------------------------------------
// Tool: get_test_status
// ---------------------------------------------------------------------------

const GetTestStatusSchema = z
  .object({
    plate_number: z
      .coerce.string()
      .regex(/^\d{5,8}$/, "Plate number must be 5-8 digits")
      .describe("Israeli license plate number"),
  })
  .strict();

// ---------------------------------------------------------------------------
// Tool: list_manufacturers (uses sampling to discover manufacturers)
// ---------------------------------------------------------------------------

const ListManufacturersSchema = z
  .object({
    search: z
      .string()
      .optional()
      .describe(
        "Optional word to filter manufacturer names (Hebrew, whole-word match on the manufacturer field), e.g. 'טויוטה'"
      ),
  })
  .strict();

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerTools(server: McpServer): void {
  // 1. search_vehicle
  server.registerTool(
    "search_vehicle",
    {
      title: "Search Vehicle by Plate Number",
      description:
        "Look up an Israeli vehicle by its license plate number (mispar rechev). " +
        "Returns make, model, year, fuel type, color, safety rating, emissions group, " +
        "roadworthiness test dates, chassis number, and more from the Ministry of Transport registry.",
      inputSchema: SearchVehicleSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ plate_number }) => {
      try {
        const result = await datastoreSearch({
          filters: { mispar_rechev: plate_number },
          limit: 5,
        });

        if (result.records.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: `No vehicle found with plate number ${plate_number}.`,
              },
            ],
          };
        }

        const text = result.records.map(formatVehicle).join("\n\n");
        return { content: [{ type: "text" as const, text: truncate(text) }] };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // 2. search_by_model
  server.registerTool(
    "search_by_model",
    {
      title: "Search Vehicles by Model",
      description:
        "Search Israeli vehicles by manufacturer, commercial name, year, or fuel type. " +
        "Manufacturer names are in Hebrew (e.g. 'טויוטה'). Commercial names are usually " +
        "in English (e.g. 'COROLLA'). " + MATCH_NOTE + " Supports pagination via limit and offset.",
      inputSchema: SearchByModelSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ manufacturer, commercial_name, year, fuel_type, exact_match, limit, offset }) => {
      try {
        const query = buildQuery(
          { tozeret_nm: manufacturer, kinuy_mishari: commercial_name },
          { shnat_yitzur: year, sug_delek_nm: fuel_type },
          exact_match
        );

        if (query.description.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: "Error: Provide at least one filter (manufacturer, commercial_name, year, or fuel_type).",
              },
            ],
            isError: true,
          };
        }

        const result = await datastoreSearch({
          filters: query.filters,
          q: query.q,
          limit,
          offset,
        });

        if (result.records.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text:
                  `No vehicles found matching [${query.description.join(", ")}].` +
                  (exact_match
                    ? " exact_match requires the full stored value (e.g. 'טויוטה יפן'); try exact_match=false."
                    : " Use list_manufacturers to see how manufacturer names are spelled in the data."),
              },
            ],
          };
        }

        const header = `Found ${result.total.toLocaleString()} vehicles matching [${query.description.join(", ")}] (showing ${result.records.length}, offset ${offset}).\n\n`;
        const body = result.records.map(formatVehicle).join("\n\n");
        const hasMore = result.total > offset + result.records.length;
        const footer = hasMore
          ? `\n\n---\n*More results available. Use offset=${offset + result.records.length} to see the next page.*`
          : "";

        return {
          content: [
            { type: "text" as const, text: truncate(header + body + footer) },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // 3. count_vehicles
  server.registerTool(
    "count_vehicles",
    {
      title: "Count Vehicles",
      description:
        "Count how many vehicles in the Israeli registry match given criteria. " +
        "Filter by manufacturer (Hebrew), fuel type, year, color, or ownership type. " +
        "Returns the total count, plus a sample of the matched manufacturer/color values when a word match is used. " +
        MATCH_NOTE + " Fuel type and ownership are exact values. " +
        "Examples: count electric cars with fuel_type 'חשמל'; count Toyotas with manufacturer 'טויוטה'.",
      inputSchema: CountVehiclesSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ manufacturer, fuel_type, year, color, ownership, exact_match }) => {
      try {
        const query = buildQuery(
          { tozeret_nm: manufacturer, tzeva_rechev: color },
          { sug_delek_nm: fuel_type, shnat_yitzur: year, baalut: ownership },
          exact_match
        );

        if (query.description.length === 0) {
          // Return total fleet size
          const result = await datastoreSearch({ limit: 0 });
          return {
            content: [
              {
                type: "text" as const,
                text: `Total vehicles in the Israeli registry: ${result.total.toLocaleString()}`,
              },
            ],
          };
        }

        // When a word match is used, fetch a small sample of the matched
        // field values so the caller can see what the match actually covered.
        const sampleFields = query.q ? Object.keys(query.q) : [];
        const result = await datastoreSearch({
          filters: query.filters,
          q: query.q,
          limit: sampleFields.length ? 1000 : 0,
          fields: sampleFields.length ? sampleFields.join(",") : undefined,
        });

        const lines = [
          `Vehicles matching [${query.description.join(", ")}]: ${result.total.toLocaleString()}`,
        ];
        const matched = matchedValues(result.records, sampleFields);
        if (matched.length && result.total > 0) {
          lines.push(
            "",
            `Matched values (from a sample of ${result.records.length.toLocaleString()} records):`,
            ...matched
          );
        }
        if (result.total === 0 && !exact_match && sampleFields.length) {
          lines.push(
            "",
            "Note: manufacturer and color are whole-word matches. Use list_manufacturers to see how names are spelled in the data."
          );
        }

        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // 4. get_test_status
  server.registerTool(
    "get_test_status",
    {
      title: "Check Vehicle Test Status",
      description:
        "Check whether an Israeli vehicle's annual roadworthiness test (test/טסט) is current or expired. " +
        "Returns the last test date, validity expiration date, and whether the test is still valid today.",
      inputSchema: GetTestStatusSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ plate_number }) => {
      try {
        const result = await datastoreSearch({
          filters: { mispar_rechev: plate_number },
          fields: "mispar_rechev,tozeret_nm,kinuy_mishari,shnat_yitzur,mivchan_acharon_dt,tokef_dt",
          limit: 1,
        });

        if (result.records.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: `No vehicle found with plate number ${plate_number}.`,
              },
            ],
          };
        }

        const rec = result.records[0];
        const validUntil = String(rec.tokef_dt || "");
        // tokef_dt is a bare date (YYYY-MM-DD) and the test is valid through
        // the end of that day, so compare calendar dates in Israel time.
        const validDay = validUntil.slice(0, 10);
        const todayIL = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
        const isValid = /^\d{4}-\d{2}-\d{2}$/.test(validDay) && validDay >= todayIL;

        const lines = [
          `# Test Status for ${rec.kinuy_mishari || rec.tozeret_nm} (${plate_number})`,
          "",
          `- **Vehicle**: ${rec.tozeret_nm} ${rec.kinuy_mishari || ""} (${rec.shnat_yitzur})`,
          `- **Last test**: ${rec.mivchan_acharon_dt || "N/A"}`,
          `- **Valid until**: ${validUntil || "N/A"}`,
          `- **Status**: ${!/^\d{4}-\d{2}-\d{2}$/.test(validDay) ? "UNKNOWN (no test expiry date in the registry)" : isValid ? "VALID" : "EXPIRED"}`,
        ];

        if (!isValid && validUntil) {
          lines.push(
            `- **Note**: Test expired on ${validUntil}. The vehicle must pass a new roadworthiness test.`
          );
        }

        return {
          content: [{ type: "text" as const, text: lines.join("\n") }],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // 5. list_manufacturers
  server.registerTool(
    "list_manufacturers",
    {
      title: "List Vehicle Manufacturers",
      description:
        "Discover vehicle manufacturer names in the Israeli registry. " +
        "Fetches a sample of up to 5,000 vehicle records and extracts unique manufacturer names " +
        "(stored as brand plus plant country, e.g. 'טויוטה יפן'). The list is a sample, not exhaustive. " +
        "Optionally filter by a manufacturer word (e.g. 'טויוטה'). Manufacturer names are in Hebrew. " +
        "Use count_vehicles with a specific manufacturer to get exact counts.",
      inputSchema: ListManufacturersSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ search }) => {
      try {
        // Fetch a sample to discover manufacturers
        const term = search?.trim();
        const result = await datastoreSearch({
          q: term ? { tozeret_nm: term } : undefined,
          fields: "tozeret_nm",
          limit: 5000,
        });

        // Aggregate unique manufacturers from the sample
        const counts = new Map<string, number>();
        for (const rec of result.records) {
          const name = String(rec.tozeret_nm || "").trim();
          if (name) {
            counts.set(name, (counts.get(name) || 0) + 1);
          }
        }

        const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);

        if (sorted.length === 0) {
          return {
            content: [
              { type: "text" as const, text: "No manufacturers found." },
            ],
          };
        }

        const lines = [
          `# Vehicle Manufacturers (from ${result.records.length.toLocaleString()} sampled records)\n`,
          "| # | Manufacturer | In sample |",
          "|---|---|---|",
        ];
        sorted.forEach(([name, count], i) => {
          lines.push(`| ${i + 1} | ${name} | ${count.toLocaleString()} |`);
        });
        lines.push(
          "\n*Counts are from a sample. Use count_vehicles with a specific manufacturer for exact totals.*"
        );

        return {
          content: [{ type: "text" as const, text: truncate(lines.join("\n")) }],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }
  );
}
