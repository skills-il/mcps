import { z } from "zod";
import { datastoreSearch, RESOURCES } from "./client.js";

// ─── Amutot Registry Fields ─────────────────────────────────────────────────

const FIELDS = {
  regNumber: "מספר עמותה",
  regDate: "תאריך רישום עמותה",
  nameHe: "שם עמותה בעברית",
  nameEn: "שם עמותה באנגלית",
  statusDate: "תאריך עדכון סטטוס",
  status: "סטטוס עמותה",
  activityClass: "סיווג פעילות ענפי",
  secondaryActivity: "תחום פעילות משני",
  lastFinancialYear: "שנת דיווח דוח כספי אחרון",
  revenue: "מחזור כספי (הכנסות)",
  totalExpenses: "סך הוצאות העמותה",
  volunteers: "כמות מתנדבים",
  employees: "כמות עובדים",
  members: "מספר חברי עמותה",
  activityRegions: "איזורי פעילות",
  lastReportYear: "שנת דיווח אחרונה",
  city: "כתובת - ישוב",
  street: "כתובת - רחוב",
  zipCode: "כתובת - מיקוד",
  goals: "מטרות עמותה",
} as const;

// ─── Foreign Donations Fields ───────────────────────────────────────────────

const DONATION_FIELDS = {
  regNumber: "מספר עמותה",
  name: "שם עמותה",
  // data.gov.il replaces '"' and ',' in Hebrew text with '~' (also in
  // column names), so the ILS column is literally "בש~ח".
  reportDate: "תאריך דיווח התרומה",
  donorEntity: "ישות מדינית זרה תורמת",
  donorType: "סוג ישות מדינית זרה תורמת (קוד)",
  amountILS: "סכום התרומה בש~ח",
  currency: "מטבע",
  exchangeRate: "שער המרה",
  purpose: "מטרת תרומה",
  conditions: "התנאים לתרומה",
  year: "שנת תרומה",
  quarter: "רבעון תרומה",
  mainFunding: "עיקר מימון תרומות מישות מדינית זרה",
} as const;

// ─── Management Certificate Fields ──────────────────────────────────────────

const CERT_FIELDS = {
  regNumber: "מספר עמותה",
  name: "שם עמותה",
  year: "שנת האישור",
  applicationSubmitted: "הגשת בקשה",
  hasApproval: "האם יש אישור",
  lastUpdate: "תאריך עדכון אחרון של רשומה",
} as const;

// ─── Public Benefit Company Fields ──────────────────────────────────────────

const PBC_FIELDS = {
  regNumber: "מספר חלצ",
  regDate: "תאריך רישום חלצ",
  nameHe: "שם חלצ בעברית",
  nameEn: "שם חלצ באנגלית",
  status: "סטטוס חלצ",
  goals: "מטרות ארגון רשמיות",
  activityClass: "סיווג פעילות ענפי",
  activityField: "תחום פעילות",
  lastFinancialYear: "שנת דיווח דוח כספי אחרון",
  revenue: "מחזור - נתונים מדוח מילולי מקוון",
  volunteers: "מתנדבים- נתונים מדוח מילולי מקוון",
  employees: "עובדים- נתונים מדוח מילולי מקוון",
  activityRegions: "איזורי פעילות",
  activityLocations: "מקומות פעילות",
  lastUpdate: "תאריך עדכון אחרון של נתוני חלצ",
  city: "כתובת - ישוב",
  street: "כתובת - רחוב",
  zipCode: "כתובת - מיקוד",
  auditDate: "תאריך ביקורת עומק אחרונה",
} as const;

// ─── Controlled Vocabularies (distinct values fetched live, 2026-11-29) ─────
// Filters on these columns are exact match, so free text like "חינוך" must be
// resolved to the stored value first. The amutot resource stores commas as
// "~"; the public benefit company resource keeps real commas.

const AMUTA_ACTIVITY_VALUES = [
  "דת",
  "חינוך~ השכלה והכשרה מקצועית",
  "שירותי רווחה",
  "קהילה וחברה",
  "ספורט",
  "תרבות או אמנות",
  "בריאות או הצלת חיים",
  "מורשת או הנצחה",
  "שיכון ופיתוח עירוני",
  "מחקר~ מדע וטכנולוגיה",
  "ארגוני סנגור~ שינוי חברתי ופוליטי",
  "סביבה ובעלי חיים",
  "קשרים בינלאומיים",
] as const;

const PBC_ACTIVITY_VALUES = [
  "חינוך, השכלה והכשרה מקצועית",
  "קהילה וחברה",
  "שירותי רווחה",
  "תרבות או אמנות",
  "ספורט",
  "דת",
  "בריאות או הצלת חיים",
  "מחקר, מדע וטכנולוגיה",
  "סביבה ובעלי חיים",
  "התנדבות וקרנות פילנטרופיות",
  "שיכון ופיתוח עירוני",
  "מורשת או הנצחה",
  "איגודים מקצועיים",
  "קשרים בינלאומיים",
  "ארגוני סנגור, שינוי חברתי ופוליטי",
] as const;

const AMUTA_STATUS_VALUES = [
  "רשומה",
  "נמחקה",
  "פורקה מרצון",
  "בהליכי פירוק מרצון",
  "חיסול עקב מיזוג",
  "הוגשה בקשת פירוק לבית משפט",
] as const;

function normalizeHe(v: string): string {
  return v.replace(/[~,]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Resolve user text to one or more stored classification values.
 * Exact (after normalising "~" and ","), then substring in either direction.
 * Throws with the list of valid values when nothing matches.
 */
function resolveVocab(
  input: string,
  values: readonly string[],
  label: string
): string[] {
  const q = normalizeHe(input);
  const exact = values.filter((v) => normalizeHe(v) === q);
  if (exact.length > 0) return exact;
  const partial = values.filter((v) => {
    const n = normalizeHe(v);
    return q.length > 0 && (n.includes(q) || q.includes(n));
  });
  if (partial.length > 0) return partial;
  throw new Error(
    `Unknown ${label} "${input}". Valid values: ${values.map((v) => normalizeHe(v)).join(" | ")}`
  );
}

function vocabFilter(values: string[]): string | string[] {
  return values.length === 1 ? values[0] : values;
}

// ─── Shared Helpers ─────────────────────────────────────────────────────────

const SUMMARY_FIELDS = [
  FIELDS.regNumber,
  FIELDS.nameHe,
  FIELDS.nameEn,
  FIELDS.status,
  FIELDS.activityClass,
  FIELDS.city,
  FIELDS.regDate,
];

function formatRecord(record: Record<string, unknown>): Record<string, unknown> {
  const formatted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "_id") continue;
    if (value !== null && value !== undefined && value !== "") {
      formatted[key] = value;
    }
  }
  return formatted;
}

function formatResults(
  records: Record<string, unknown>[],
  total: number
): string {
  if (records.length === 0) {
    return `No results found. Total matching: ${total}`;
  }

  const formatted = records.map(formatRecord);
  return JSON.stringify({ total, count: formatted.length, records: formatted }, null, 2);
}

// ═══════════════════════════════════════════════════════════════════════════
// EXISTING TOOLS: Amutot Registry
// ═══════════════════════════════════════════════════════════════════════════

export const searchAmutaSchema = z.object({
  query: z
    .string()
    .optional()
    .describe("Search text (Hebrew or English name)"),
  number: z
    .number()
    .int()
    .optional()
    .describe("Registration number (starts with 58)"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe("Max results to return (default 10, max 100)"),
  offset: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe("Offset for pagination (default 0)"),
});

export async function searchAmuta(
  args: z.infer<typeof searchAmutaSchema>
): Promise<string> {
  if (!args.query && !args.number) {
    throw new Error("Provide either a search query (text) or a registration number.");
  }

  if (args.number) {
    const result = await datastoreSearch({
      resourceId: RESOURCES.amutot,
      filters: { [FIELDS.regNumber]: args.number },
      limit: 1,
    });
    return formatResults(result.result.records, result.result.total);
  }

  const result = await datastoreSearch({
    resourceId: RESOURCES.amutot,
    q: args.query,
    fields: SUMMARY_FIELDS,
    limit: args.limit,
    offset: args.offset,
  });
  return formatResults(result.result.records, result.result.total);
}

export const getAmutaDetailsSchema = z.object({
  registration_number: z
    .number()
    .int()
    .describe("Amuta registration number (starts with 58)"),
});

export async function getAmutaDetails(
  args: z.infer<typeof getAmutaDetailsSchema>
): Promise<string> {
  const result = await datastoreSearch({
    resourceId: RESOURCES.amutot,
    filters: { [FIELDS.regNumber]: args.registration_number },
    limit: 1,
  });

  if (result.result.records.length === 0) {
    return `No amuta found with registration number ${args.registration_number}`;
  }

  const record = formatRecord(result.result.records[0]);
  return JSON.stringify(record, null, 2);
}

export const searchByActivitySchema = z.object({
  activity_type: z
    .string()
    .describe(
      "Activity classification in Hebrew. One of: דת, חינוך השכלה והכשרה מקצועית, שירותי רווחה, קהילה וחברה, ספורט, תרבות או אמנות, בריאות או הצלת חיים, מורשת או הנצחה, שיכון ופיתוח עירוני, מחקר מדע וטכנולוגיה, ארגוני סנגור שינוי חברתי ופוליטי, סביבה ובעלי חיים, קשרים בינלאומיים. A unique part also works (e.g. 'חינוך', 'בריאות', 'סביבה')."
    ),
  city: z
    .string()
    .optional()
    .describe("Filter by city name in Hebrew (optional)"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe("Max results to return (default 10, max 100)"),
  offset: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe("Offset for pagination (default 0)"),
});

export async function searchByActivity(
  args: z.infer<typeof searchByActivitySchema>
): Promise<string> {
  const activity = resolveVocab(args.activity_type, AMUTA_ACTIVITY_VALUES, "activity_type");
  const filters: Record<string, string | string[]> = {
    [FIELDS.activityClass]: vocabFilter(activity),
  };
  if (args.city) {
    filters[FIELDS.city] = args.city;
  }

  const result = await datastoreSearch({
    resourceId: RESOURCES.amutot,
    filters,
    fields: SUMMARY_FIELDS,
    limit: args.limit,
    offset: args.offset,
  });
  if (result.result.records.length === 0) {
    return `No results found for activity ${activity.join(" / ")}${args.city ? ` in "${args.city}"` : ""}. Total matching: ${result.result.total}. City names must match the registry spelling exactly (e.g. "תל אביב - יפו").`;
  }
  return JSON.stringify(
    {
      activity_filter: activity,
      total: result.result.total,
      count: result.result.records.length,
      records: result.result.records.map(formatRecord),
    },
    null,
    2
  );
}

export const getFinancialInfoSchema = z.object({
  registration_number: z
    .number()
    .int()
    .describe("Amuta registration number (starts with 58)"),
});

export async function getFinancialInfo(
  args: z.infer<typeof getFinancialInfoSchema>
): Promise<string> {
  const financialFields = [
    FIELDS.regNumber,
    FIELDS.nameHe,
    FIELDS.nameEn,
    FIELDS.lastFinancialYear,
    FIELDS.revenue,
    FIELDS.totalExpenses,
    FIELDS.volunteers,
    FIELDS.employees,
    FIELDS.members,
    FIELDS.lastReportYear,
  ];

  const result = await datastoreSearch({
    resourceId: RESOURCES.amutot,
    filters: { [FIELDS.regNumber]: args.registration_number },
    fields: financialFields,
    limit: 1,
  });

  if (result.result.records.length === 0) {
    return `No amuta found with registration number ${args.registration_number}`;
  }

  const record = formatRecord(result.result.records[0]);
  return JSON.stringify(record, null, 2);
}

export const countAmutotSchema = z.object({
  status: z
    .string()
    .optional()
    .describe(
      "Filter by status in Hebrew. One of: רשומה (registered), נמחקה (struck off), פורקה מרצון (voluntarily dissolved), בהליכי פירוק מרצון, חיסול עקב מיזוג, הוגשה בקשת פירוק לבית משפט"
    ),
  activity_type: z
    .string()
    .optional()
    .describe("Filter by activity classification in Hebrew (same values as search_by_activity, e.g. 'חינוך', 'שירותי רווחה')"),
  city: z
    .string()
    .optional()
    .describe("Filter by city name in Hebrew"),
});

export async function countAmutot(
  args: z.infer<typeof countAmutotSchema>
): Promise<string> {
  const filters: Record<string, string | string[]> = {};
  if (args.status) {
    filters[FIELDS.status] = vocabFilter(
      resolveVocab(args.status, AMUTA_STATUS_VALUES, "status")
    );
  }
  if (args.activity_type) {
    filters[FIELDS.activityClass] = vocabFilter(
      resolveVocab(args.activity_type, AMUTA_ACTIVITY_VALUES, "activity_type")
    );
  }
  if (args.city) {
    filters[FIELDS.city] = args.city;
  }

  const result = await datastoreSearch({
    resourceId: RESOURCES.amutot,
    filters: Object.keys(filters).length > 0 ? filters : undefined,
    limit: 0,
  });

  const response: Record<string, unknown> = {
    total: result.result.total,
  };
  if (Object.keys(filters).length > 0) {
    response.filters = filters;
  }

  return JSON.stringify(response, null, 2);
}

// ═══════════════════════════════════════════════════════════════════════════
// NEW TOOLS: Foreign Political Donations
// ═══════════════════════════════════════════════════════════════════════════

export const searchForeignDonationsSchema = z.object({
  query: z
    .string()
    .optional()
    .describe("Search text (amuta name or donor entity name, in Hebrew)"),
  registration_number: z
    .number()
    .int()
    .optional()
    .describe("Amuta registration number to get all its foreign donations"),
  year: z
    .number()
    .int()
    .optional()
    .describe("Filter by donation year (e.g. 2024)"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20)
    .describe("Max results to return (default 20, max 100)"),
  offset: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe("Offset for pagination (default 0)"),
});

export async function searchForeignDonations(
  args: z.infer<typeof searchForeignDonationsSchema>
): Promise<string> {
  if (!args.query && !args.registration_number && !args.year) {
    throw new Error("Provide at least one filter: query text, registration_number, or year.");
  }

  const filters: Record<string, string | number> = {};
  if (args.registration_number) {
    filters[DONATION_FIELDS.regNumber] = args.registration_number;
  }
  if (args.year) {
    filters[DONATION_FIELDS.year] = args.year;
  }

  const result = await datastoreSearch({
    resourceId: RESOURCES.foreignDonations,
    q: args.query,
    filters: Object.keys(filters).length > 0 ? filters : undefined,
    limit: args.limit,
    offset: args.offset,
    sort: `${DONATION_FIELDS.year} desc`,
  });
  return formatResults(result.result.records, result.result.total);
}

export const getAmutaDonationSummarySchema = z.object({
  registration_number: z
    .number()
    .int()
    .describe("Amuta registration number (starts with 58)"),
});

const DONATION_PAGE = 1000;
const DONATION_LIST_CAP = 100;

export async function getAmutaDonationSummary(
  args: z.infer<typeof getAmutaDonationSummarySchema>
): Promise<string> {
  const filters = { [DONATION_FIELDS.regNumber]: args.registration_number };
  const sort = `${DONATION_FIELDS.year} desc`;

  // Fetch every donation (in pages) so totals cover the full history, not
  // just the first page. Only the first DONATION_LIST_CAP are listed.
  const all: Record<string, unknown>[] = [];
  let total = 0;
  for (let offset = 0; offset === 0 || offset < total; offset += DONATION_PAGE) {
    const page = await datastoreSearch({
      resourceId: RESOURCES.foreignDonations,
      filters,
      limit: DONATION_PAGE,
      offset,
      sort,
    });
    total = page.result.total;
    all.push(...page.result.records);
    if (page.result.records.length < DONATION_PAGE) break;
  }

  if (all.length === 0) {
    return `No foreign donations found for amuta ${args.registration_number}`;
  }

  let totalILS = 0;
  const donors = new Set<string>();
  const byYear = new Map<number, number>();

  for (const r of all) {
    const amount = Number(r[DONATION_FIELDS.amountILS]) || 0;
    totalILS += amount;
    if (r[DONATION_FIELDS.donorEntity]) donors.add(String(r[DONATION_FIELDS.donorEntity]));
    const year = Number(r[DONATION_FIELDS.year]);
    if (year) byYear.set(year, (byYear.get(year) ?? 0) + amount);
  }

  const name = all[0][DONATION_FIELDS.name];
  const listed = all.slice(0, DONATION_LIST_CAP).map(formatRecord);
  return JSON.stringify({
    registration_number: args.registration_number,
    ...(name ? { name } : {}),
    total_donations: total,
    total_amount_ils: Math.round(totalILS),
    unique_donors: donors.size,
    amount_ils_by_year: Object.fromEntries(
      [...byYear.entries()].sort((x, y) => y[0] - x[0]).map(([y, v]) => [String(y), Math.round(v)])
    ),
    years_covered: [...byYear.keys()].sort((x, y) => y - x),
    showing: listed.length,
    ...(listed.length < all.length && {
      note: `Totals cover all ${all.length} donations; only the ${listed.length} most recent are listed. Use search_foreign_donations with registration_number and offset for the rest.`,
    }),
    donations: listed,
  }, null, 2);
}

// ═══════════════════════════════════════════════════════════════════════════
// NEW TOOLS: Proper Management Certificate (Nihul Takin)
// ═══════════════════════════════════════════════════════════════════════════

export const checkManagementCertificateSchema = z.object({
  registration_number: z
    .number()
    .int()
    .describe("Amuta registration number (starts with 58)"),
  year: z
    .number()
    .int()
    .optional()
    .describe("Specific year to check (omit to get all years)"),
});

export async function checkManagementCertificate(
  args: z.infer<typeof checkManagementCertificateSchema>
): Promise<string> {
  // Certificate resource stores registration number as text
  const regStr = String(args.registration_number);
  const filters: Record<string, string | number> = {
    [CERT_FIELDS.regNumber]: regStr,
  };
  if (args.year) {
    filters[CERT_FIELDS.year] = args.year;
  }

  const result = await datastoreSearch({
    resourceId: RESOURCES.managementCertificate,
    filters,
    limit: 50,
    sort: `${CERT_FIELDS.year} desc`,
  });

  if (result.result.records.length === 0) {
    return `No management certificate records found for ${regStr}${args.year ? ` in ${args.year}` : ""}`;
  }

  const records = result.result.records.map(formatRecord);
  return JSON.stringify({ total: result.result.total, records }, null, 2);
}

export const searchCertificatesSchema = z.object({
  year: z
    .number()
    .int()
    .describe("Year to check certificates for (e.g. 2024)"),
  has_approval: z
    .string()
    .optional()
    .describe("Filter by approval status, exact value: 'נחתם אישור' (approved), 'אין אישור' (not approved), 'מבוטל' (cancelled), 'בבדיקה מקצועית' (under review)"),
  query: z
    .string()
    .optional()
    .describe("Search by amuta name in Hebrew"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20)
    .describe("Max results to return (default 20, max 100)"),
  offset: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe("Offset for pagination (default 0)"),
});

export async function searchCertificates(
  args: z.infer<typeof searchCertificatesSchema>
): Promise<string> {
  const filters: Record<string, string | number> = {
    [CERT_FIELDS.year]: args.year,
  };
  if (args.has_approval) {
    filters[CERT_FIELDS.hasApproval] = args.has_approval;
  }

  const result = await datastoreSearch({
    resourceId: RESOURCES.managementCertificate,
    q: args.query,
    filters,
    limit: args.limit,
    offset: args.offset,
  });
  return formatResults(result.result.records, result.result.total);
}

// ═══════════════════════════════════════════════════════════════════════════
// NEW TOOLS: Public Benefit Companies (חל"צ)
// ═══════════════════════════════════════════════════════════════════════════

const PBC_SUMMARY_FIELDS = [
  PBC_FIELDS.regNumber,
  PBC_FIELDS.nameHe,
  PBC_FIELDS.nameEn,
  PBC_FIELDS.status,
  PBC_FIELDS.activityClass,
  PBC_FIELDS.city,
  PBC_FIELDS.regDate,
];

export const searchPublicBenefitCompanySchema = z.object({
  query: z
    .string()
    .optional()
    .describe("Search text (Hebrew or English name)"),
  number: z
    .number()
    .int()
    .optional()
    .describe("Public benefit company registration number"),
  activity_type: z
    .string()
    .optional()
    .describe("Activity classification in Hebrew, e.g. 'חינוך', 'קהילה וחברה', 'התנדבות וקרנות פילנטרופיות' (a unique part of the name works)"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe("Max results to return (default 10, max 100)"),
  offset: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe("Offset for pagination (default 0)"),
});

export async function searchPublicBenefitCompany(
  args: z.infer<typeof searchPublicBenefitCompanySchema>
): Promise<string> {
  if (!args.query && !args.number && !args.activity_type) {
    throw new Error("Provide at least one filter: query text, number, or activity_type.");
  }

  if (args.number) {
    const result = await datastoreSearch({
      resourceId: RESOURCES.publicBenefitCompanies,
      filters: { [PBC_FIELDS.regNumber]: args.number },
      limit: 1,
    });
    return formatResults(result.result.records, result.result.total);
  }

  const filters: Record<string, string | string[]> = {};
  if (args.activity_type) {
    filters[PBC_FIELDS.activityClass] = vocabFilter(
      resolveVocab(args.activity_type, PBC_ACTIVITY_VALUES, "activity_type")
    );
  }

  const result = await datastoreSearch({
    resourceId: RESOURCES.publicBenefitCompanies,
    q: args.query,
    filters: Object.keys(filters).length > 0 ? filters : undefined,
    fields: PBC_SUMMARY_FIELDS,
    limit: args.limit,
    offset: args.offset,
  });
  return formatResults(result.result.records, result.result.total);
}

export const getPublicBenefitCompanyDetailsSchema = z.object({
  registration_number: z
    .number()
    .int()
    .describe("Public benefit company registration number"),
});

export async function getPublicBenefitCompanyDetails(
  args: z.infer<typeof getPublicBenefitCompanyDetailsSchema>
): Promise<string> {
  const result = await datastoreSearch({
    resourceId: RESOURCES.publicBenefitCompanies,
    filters: { [PBC_FIELDS.regNumber]: args.registration_number },
    limit: 1,
  });

  if (result.result.records.length === 0) {
    return `No public benefit company found with registration number ${args.registration_number}`;
  }

  const record = formatRecord(result.result.records[0]);
  return JSON.stringify(record, null, 2);
}
