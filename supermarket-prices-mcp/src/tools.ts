import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  fetchText,
  fetchXml,
  extractXmlBlocks,
  extractXmlBlockContents,
  extractXmlElements,
  extractHtmlBlocks,
  stripTags,
} from "./client.js";
import { LOCALITIES } from "./localities.js";

// ---------------------------------------------------------------------------
// URL validation -- restrict to known Israeli supermarket price domains (SSRF prevention)
// ---------------------------------------------------------------------------

const ALLOWED_DOMAINS = [
  'prices.shufersal.co.il',
  'pricesprodpublic.blob.core.windows.net',   // Shufersal serves price files from this Azure CDN
  'publishedprices.co.il',
  'url.retail.publishedprices.co.il',
  'prices.mega.co.il',
  'prices.ybitan.co.il',
  'prices.carrefour.co.il',
];

export function validateUrl(url: string): void {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Only HTTP(S) URLs are allowed, got: ${parsed.protocol}`);
  }
  const isAllowed = ALLOWED_DOMAINS.some(d => parsed.hostname === d || parsed.hostname.endsWith('.' + d));
  if (!isAllowed) {
    throw new Error(`URL domain not in allowlist: ${parsed.hostname}. Allowed domains: ${ALLOWED_DOMAINS.join(', ')}`);
  }
}

/**
 * Decode the HTML entities that appear in href attributes scraped from the
 * Shufersal listing page. The Azure blob download URLs carry a SAS token whose
 * `&` separators are HTML-escaped to `&amp;` in the markup; left literal they
 * corrupt the SAS signature and Azure returns 404. Decoding restores the raw
 * query string so the signed URL validates.
 */
export function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

// ---------------------------------------------------------------------------
// Chain registry -- all chains mandated to publish under the 2014 Food Act
// ---------------------------------------------------------------------------

interface ChainInfo {
  id: string;
  nameHe: string;
  nameEn: string;
  dataSource: "web" | "ftp" | "publishprice";
  /** URL for web/publishprice sources, FTP username for ftp sources */
  endpoint: string;
  /** Whether this MCP can directly fetch price files from this chain */
  directAccess: boolean;
}

const CHAINS: Record<string, ChainInfo> = {
  shufersal: {
    id: "7290027600007",
    nameHe: "שופרסל",
    nameEn: "Shufersal",
    dataSource: "web",
    endpoint: "https://prices.shufersal.co.il/",
    directAccess: true,
  },
  rami_levy: {
    id: "7290058140886",
    nameHe: "רמי לוי",
    nameEn: "Rami Levy",
    dataSource: "ftp",
    endpoint: "RamiLevi",
    directAccess: false,
  },
  yeinot_bitan: {
    id: "7290055700007",
    nameHe: "יינות ביתן",
    nameEn: "Yeinot Bitan / Carrefour",
    dataSource: "publishprice",
    endpoint: "https://prices.carrefour.co.il/",
    directAccess: true,
  },
  osher_ad: {
    id: "7290103152017",
    nameHe: "אושר עד",
    nameEn: "Osher Ad",
    dataSource: "ftp",
    endpoint: "osherad",
    directAccess: false,
  },
  victory: {
    id: "7290696200003",
    nameHe: "ויקטורי",
    nameEn: "Victory",
    dataSource: "ftp",
    endpoint: "Victory",
    directAccess: false,
  },
  tiv_taam: {
    id: "7290873255550",
    nameHe: "טיב טעם",
    nameEn: "Tiv Taam",
    dataSource: "ftp",
    endpoint: "TivTaam",
    directAccess: false,
  },
  hazi_hinam: {
    id: "7290700100008",
    nameHe: "חצי חינם",
    nameEn: "Hazi Hinam",
    dataSource: "ftp",
    endpoint: "HaziHinam",
    directAccess: false,
  },
  yohananof: {
    id: "7290803800003",
    nameHe: "יוחננוף",
    nameEn: "Yohananof",
    dataSource: "ftp",
    endpoint: "yohananof",
    directAccess: false,
  },
  mega: {
    id: "7290055700014",
    nameHe: "מגה",
    nameEn: "Mega",
    dataSource: "ftp",
    endpoint: "Mega",
    directAccess: false,
  },
  dor_alon: {
    id: "7290492000005",
    nameHe: "דור אלון",
    nameEn: "Dor Alon",
    dataSource: "ftp",
    endpoint: "doralon",
    directAccess: false,
  },
  bareket: {
    id: "7290875100003",
    nameHe: "עוף והודו ברקת",
    nameEn: "Bareket",
    dataSource: "ftp",
    endpoint: "Bareket",
    directAccess: false,
  },
  mahsani_ashuk: {
    id: "7290661400001",
    nameHe: "מחסני השוק",
    nameEn: "Mahsani A'Shuk",
    dataSource: "ftp",
    endpoint: "MahsaniAShuk",
    directAccess: false,
  },
  zol_vebegadol: {
    id: "7290058173198",
    nameHe: "זול ובגדול",
    nameEn: "Zol VeBegadol",
    dataSource: "ftp",
    endpoint: "ZolVeBegadol",
    directAccess: false,
  },
  super_pharm: {
    id: "7290172900007",
    nameHe: "סופר פארם",
    nameEn: "Super-Pharm",
    dataSource: "ftp",
    endpoint: "SuperPharm",
    directAccess: false,
  },
  king_store: {
    id: "7290058108879",
    nameHe: "קינג סטור",
    nameEn: "King Store",
    dataSource: "ftp",
    endpoint: "KingStore",
    directAccess: false,
  },
  stop_market: {
    id: "7290639000004",
    nameHe: "סטופ מרקט",
    nameEn: "Stop Market",
    dataSource: "ftp",
    endpoint: "StopMarket",
    directAccess: false,
  },
  polizer: {
    id: "7291059100008",
    nameHe: "פוליצר",
    nameEn: "Polizer",
    dataSource: "ftp",
    endpoint: "polizer",
    directAccess: false,
  },
  good_pharm: {
    id: "7290058197699",
    nameHe: "גוד פארם",
    nameEn: "Good Pharm",
    dataSource: "ftp",
    endpoint: "GoodPharm",
    directAccess: false,
  },
  keshet: {
    id: "7290785400000",
    nameHe: "קשת טעמים",
    nameEn: "Keshet Taamim",
    dataSource: "ftp",
    endpoint: "Keshet",
    directAccess: false,
  },
  cofix: {
    id: "7291056200008",
    nameHe: "קופיקס",
    nameEn: "Cofix",
    dataSource: "ftp",
    endpoint: "Cofix",
    directAccess: false,
  },
  het_cohen: {
    id: "7290700100015",
    nameHe: 'ח. כהן',
    nameEn: "Het Cohen",
    dataSource: "ftp",
    endpoint: "HetCohen",
    directAccess: false,
  },
  salach_dabach: {
    id: "7290526500006",
    nameHe: "סאלח דבאח",
    nameEn: "Salach D'abach",
    dataSource: "ftp",
    endpoint: "SalachDabach",
    directAccess: false,
  },
  super_yuda: {
    id: "7290058148776",
    nameHe: "סופר יודה",
    nameEn: "Super Yuda",
    dataSource: "ftp",
    endpoint: "SuperYuda",
    directAccess: false,
  },
  super_sapir: {
    id: "7290058156607",
    nameHe: "סופר ספיר",
    nameEn: "Super Sapir",
    dataSource: "ftp",
    endpoint: "SuperSapir",
    directAccess: false,
  },
  quik: {
    id: "7290058169201",
    nameHe: "קוויק",
    nameEn: "Quik",
    dataSource: "ftp",
    endpoint: "Quik",
    directAccess: false,
  },
  maayan_2000: {
    id: "7290058159628",
    nameHe: "מעיין אלפיים",
    nameEn: "Maayan 2000",
    dataSource: "ftp",
    endpoint: "Maayan2000",
    directAccess: false,
  },
  netiv_hased: {
    id: "7290058177776",
    nameHe: "נתיב החסד",
    nameEn: "Netiv HaHesed",
    dataSource: "ftp",
    endpoint: "NetivHased",
    directAccess: false,
  },
  shefa_barcart_ashem: {
    id: "7290058134977",
    nameHe: "שפע ברכת השם",
    nameEn: "Shefa Birkat Hashem",
    dataSource: "ftp",
    endpoint: "ShefaBarcartAshem",
    directAccess: false,
  },
  shuk_ahir: {
    id: "7290058177998",
    nameHe: "שוק העיר",
    nameEn: "Shuk Ha'Ir",
    dataSource: "ftp",
    endpoint: "ShukAhir",
    directAccess: false,
  },
  yellow: {
    id: "7290058194988",
    nameHe: "יילו",
    nameEn: "Yellow",
    dataSource: "ftp",
    endpoint: "Yellow",
    directAccess: false,
  },
  fresh_market: {
    id: "7290876100000",
    nameHe: "פרש מרקט / סופר דוש",
    nameEn: "Fresh Market / Super Dosh",
    dataSource: "ftp",
    endpoint: "FreshMarketAndSuperDosh",
    directAccess: false,
  },
  meshnat_yosef: {
    id: "7290058189984",
    nameHe: "משנת יוסף",
    nameEn: "Meshnat Yosef",
    dataSource: "ftp",
    endpoint: "MeshnatYosef",
    directAccess: false,
  },
  wolt: {
    id: "7290058199068",
    nameHe: "וולט",
    nameEn: "Wolt",
    dataSource: "ftp",
    endpoint: "Wolt",
    directAccess: false,
  },
};

const CHAIN_KEYS = Object.keys(CHAINS);

/**
 * ScraperFactory names accepted by enabled_scrapers in the OpenIsraeliSupermarkets
 * Python scraper (pip package il-supermarket-scraper), as listed in its README
 * on 2026-11-29. Most equal the chain key upper-cased; the rest are mapped below.
 */
const SCRAPER_NAMES = new Set([
  "BAREKET", "YAYNO_BITAN_AND_CARREFOUR", "COFIX", "CITY_MARKET_KIRYATGAT", "CITY_MARKET_SHOPS",
  "DOR_ALON", "GOOD_PHARM", "HAZI_HINAM", "HET_COHEN", "KESHET", "KING_STORE", "MAAYAN_2000",
  "MAHSANI_ASHUK", "MAHSANI_ASHUK_NEW_SOURCE", "NETIV_HASED", "MESHMAT_YOSEF_1", "MESHMAT_YOSEF_2",
  "OSHER_AD", "POLIZER", "RAMI_LEVY", "SALACH_DABACH", "SHEFA_BARCART_ASHEM", "SHUFERSAL",
  "SHUK_AHIR", "STOP_MARKET", "SUPER_PHARM", "SUPER_YUDA", "SUPER_SAPIR",
  "FRESH_MARKET_AND_SUPER_DOSH", "QUIK", "TIV_TAAM", "VICTORY", "VICTORY_NEW_SOURCE", "YELLOW",
  "YOHANANOF", "ZOL_VEBEGADOL", "WOLT",
]);
const SCRAPER_NAME_OVERRIDES: Record<string, string> = {
  fresh_market: "FRESH_MARKET_AND_SUPER_DOSH",
  meshnat_yosef: "MESHMAT_YOSEF_1",
  yeinot_bitan: "YAYNO_BITAN_AND_CARREFOUR",
};

export function scraperNameFor(key: string): string | undefined {
  const name = SCRAPER_NAME_OVERRIDES[key] ?? key.toUpperCase();
  return SCRAPER_NAMES.has(name) ? name : undefined;
}
const SHUFERSAL_ORIGIN = new URL(CHAINS.shufersal.endpoint).origin;

// XML element names as they appear in the live PriceFull / PromoFull / Stores
// files (verified 2026-11-29 against Shufersal and Carrefour/Yeinot Bitan).
// Matching is exact-name and case-insensitive.
const PRICE_ITEM_FIELDS = [
  "PriceUpdateTime",
  "ItemCode",
  "ItemType",
  "ItemName",
  "ManufactureName",
  "ManufactureCountry",
  "ManufactureItemDescription",
  "UnitQty",
  "Quantity",
  "UnitOfMeasure",
  "bIsWeighted",
  "QtyInPackage",
  "ItemPrice",
  "UnitOfMeasurePrice",
  "AllowDiscount",
  "ItemStatus",
  "LastSaleDateTime",
];

/** Spelling variants seen in older docs; read as fallbacks only. */
const PRICE_ITEM_FALLBACK_FIELDS = [
  "PriceUpdateDate",
  "ManufacturerName",
  "ManufacturerItemDescription",
];

const STORE_FIELDS = [
  "StoreID",
  "BikoretNo",
  "StoreType",
  "StoreName",
  "Address",
  "City",
  "ZIPCode",
];

/** Parse <Item> records, folding legacy spellings into the live names. */
export function parsePriceItems(xml: string): Record<string, string>[] {
  const items = extractXmlBlocks(xml, "Item", [
    ...PRICE_ITEM_FIELDS,
    ...PRICE_ITEM_FALLBACK_FIELDS,
  ]);
  for (const it of items) {
    it.PriceUpdateTime ||= it.PriceUpdateDate ?? "";
    it.ManufactureName ||= it.ManufacturerName ?? "";
    it.ManufactureItemDescription ||= it.ManufacturerItemDescription ?? "";
  }
  return items;
}

/** Per-<Promotion> header fields. */
const PROMO_FIELDS = [
  "PromotionID",
  "PromotionDescription",
  "PromotionUpdateTime",
  "PromotionStartDateTime",
  "PromotionEndDateTime",
  "PromotionStartHour",
  "PromotionEndHour",
  "PromotionDays",
  "AllowMultipleDiscounts",
  "RedemptionLimit",
  "MinNoOfItemOffered",
  "ClubID",
  "IsGiftItem",
  "AdditionalIsCoupon",
  "AdditionalRestrictions",
  "Remarks",
];

/** Per-<Group> fields (Promotion > Groups > Group). */
const PROMO_GROUP_FIELDS = ["GroupID", "MinPurchaseAmount", "DiscountType"];

/** Per-<PromotionItem> fields (Group > PromotionItems > PromotionItem). */
const PROMO_ITEM_FIELDS = [
  "ItemCode",
  "ItemType",
  "RewardType",
  "MinQty",
  "MaxQty",
  "DiscountRate",
  "DiscountedPrice",
  "DiscountedPricePerMida",
  "bIsWeighted",
];

export interface ParsedPromotion {
  header: Record<string, string>;
  id: string;
  description: string;
  groups: Array<{ fields: Record<string, string>; items: Record<string, string>[] }>;
  items: Record<string, string>[];
}

/** Parse <Promotion> blocks with their nested Groups > Group > PromotionItems > PromotionItem. */
export function parsePromotions(xml: string): ParsedPromotion[] {
  const out: ParsedPromotion[] = [];
  for (const block of extractXmlBlockContents(xml, "Promotion")) {
    // Header fields live before <Groups>; reading them from that slice keeps a
    // nested element from shadowing a header one.
    const groupsAt = block.toLowerCase().indexOf("<groups");
    const head = groupsAt === -1 ? block : block.slice(0, groupsAt);
    const header: Record<string, string> = {};
    for (const f of PROMO_FIELDS) {
      const v = extractXmlElements(head, f);
      if (v.length > 0) header[f] = v[0];
    }
    const groups = extractXmlBlockContents(block, "Group").map((g) => {
      const itemsAt = g.toLowerCase().indexOf("<promotionitems");
      const gHead = itemsAt === -1 ? g : g.slice(0, itemsAt);
      const fields: Record<string, string> = {};
      for (const f of PROMO_GROUP_FIELDS) {
        const v = extractXmlElements(gHead, f);
        if (v.length > 0) fields[f] = v[0];
      }
      return { fields, items: extractXmlBlocks(g, "PromotionItem", PROMO_ITEM_FIELDS) };
    });
    out.push({
      header,
      id: header.PromotionID ?? "?",
      description: header.PromotionDescription ?? "",
      groups,
      items: groups.flatMap((g) => g.items),
    });
  }
  return out;
}

function num(v: string | undefined): number {
  if (v === undefined || v.trim() === "") return NaN;
  return parseFloat(v);
}

function fmtDateTime(v: string | undefined): string {
  if (!v) return "";
  return v.replace("T", " ").replace(/:\d{2}(\.\d+)?$/, "");
}

/**
 * Describe the reward of one PromotionItem. Verified live (2026-11-29) by
 * comparing PromoFull against PriceFull for the same store: DiscountRate is a
 * percentage in plain units (5 = 5%, 32.20 = 32.2%), and DiscountedPrice is the
 * total promo price for MinQty units ("2 for 8.00"). A rate of 100 with price 0
 * is a free item.
 */
export function describeReward(item: Record<string, string>): string | undefined {
  const qty = num(item.MinQty);
  const rate = num(item.DiscountRate);
  const price = num(item.DiscountedPrice);
  const qtyPrefix = qty > 1 ? `${Number.isInteger(qty) ? qty : qty.toFixed(2)} for ` : "";
  if (rate === 100 && !(price > 0)) {
    return qty > 1 ? `free (100% off), on ${qty} units` : "free item (100% off)";
  }
  if (price > 0) {
    const pct = rate > 0 ? ` (${rate}% off the regular price)` : "";
    return `${qtyPrefix}${price.toFixed(2)} ILS${pct}`;
  }
  if (rate > 0) {
    return `${rate}% off${qty > 1 ? ` when buying ${qty}` : ""}`;
  }
  return undefined;
}

export function formatPromotion(promo: ParsedPromotion): string[] {
  const h = promo.header;
  const lines: string[] = [`Promotion #${promo.id}`];
  if (promo.description) lines.push(`  ${promo.description}`);

  const start = fmtDateTime(h.PromotionStartDateTime);
  const end = fmtDateTime(h.PromotionEndDateTime);
  if (start || end) lines.push(`  Valid: ${start || "?"} to ${end || "?"}`);
  if (h.PromotionStartHour || h.PromotionEndHour) {
    lines.push(
      `  Daily hours: ${fmtDateTime(h.PromotionStartHour) || "?"} to ${fmtDateTime(h.PromotionEndHour) || "?"}`
    );
  }

  const rewards = [...new Set(promo.items.map(describeReward).filter(Boolean))] as string[];
  if (rewards.length === 1) {
    lines.push(`  Deal: ${rewards[0]}`);
  } else if (rewards.length > 1) {
    const rates = new Set(promo.items.map((i) => num(i.DiscountRate)));
    const [onlyRate] = [...rates];
    if (rates.size === 1 && onlyRate > 0 && onlyRate < 100) {
      lines.push(`  Deal: ${onlyRate}% off (promo price varies by item)`);
      rewards.length = 0;
    }
  }
  if (rewards.length > 1) {
    lines.push(`  Deal (varies by item): ${rewards.slice(0, 3).join("; ")}${rewards.length > 3 ? "; ..." : ""}`);
  }

  const minPurchase = promo.groups
    .map((g) => num(g.fields.MinPurchaseAmount))
    .find((v) => v > 0);
  if (minPurchase !== undefined) {
    lines.push(`  Min purchase amount (as published): ${minPurchase.toFixed(2)} ILS`);
  }
  if (h.ClubID && !/^0(\D|$)/.test(h.ClubID.trim())) {
    lines.push(`  Club / audience: ${h.ClubID}`);
  }
  if (h.AdditionalIsCoupon === "1") lines.push("  Coupon: yes");

  const codes = [...new Set(promo.items.map((i) => i.ItemCode).filter(Boolean))];
  if (codes.length > 0) {
    const shown = codes.slice(0, 5);
    lines.push(
      `  Applies to ${codes.length} product(s): ${shown.join(", ")}${codes.length > 5 ? "..." : ""}`
    );
  }
  return lines;
}

// ---------------------------------------------------------------------------
// File-name timestamps
// ---------------------------------------------------------------------------

/**
 * Extract the publication timestamp from a price-file name.
 *
 * Live formats (2026-11-29):
 *   PriceFull7290027600007-001-357-20261129-034000.gz   (chain-sub-store-YYYYMMDD-HHMMSS)
 *   Stores7290027600007-000-20261129-020.gz             (Shufersal listing, truncated time)
 *   pricefull7290058140886-039-202610120515.gz          (older Cerberus, YYYYMMDDHHmm)
 *
 * The 13-digit chain ID comes first, so a bare /\d{8}/ grabs its first 8 digits
 * (the 1.2.0 bug that printed "7290-02-76"). We skip the type prefix and chain
 * ID, then look for a dash-led 20YYMMDD with a valid month and day.
 */
export function parseFileTimestamp(name: string): string {
  const base = name.replace(/\?.*$/, "").replace(/\.(gz|xml)$/i, "");
  const rest = base.replace(/^[A-Za-z]+\d{13}/, "");
  const re = /-(20\d{2})(\d{2})(\d{2})(?:-?(\d{2})(\d{2})(\d{2})?)?(?=-|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest)) !== null) {
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    if (m[4] !== undefined && Number(m[4]) < 24 && Number(m[5]) < 60) {
      return `${date} ${m[4]}:${m[5]}`;
    }
    return date;
  }
  // Fallback: a dash-led 8-digit date followed by a short (truncated) time.
  const loose = rest.match(/-(20\d{2})(\d{2})(\d{2})-\d{1,3}$/);
  if (loose && Number(loose[2]) >= 1 && Number(loose[2]) <= 12) {
    return `${loose[1]}-${loose[2]}-${loose[3]}`;
  }
  return "unknown";
}

// ---------------------------------------------------------------------------
// City (CBS locality code) matching
// ---------------------------------------------------------------------------

/** Normalise a place name for comparison: lower-case, drop quotes/dashes/dots, collapse spaces. */
export function normalizePlace(s: string): string {
  return s
    .toLowerCase()
    .replace(/["'\u05F3\u05F4`.,()\-\u2013]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const LOCALITY_BY_CODE = new Map<number, { he: string; en: string }>();
for (const [code, he, en] of LOCALITIES) LOCALITY_BY_CODE.set(code, { he, en });

/** Look up a CBS locality code (as found in <City>). Leading zeros are ignored. */
export function localityName(code: string): { he: string; en: string } | undefined {
  const t = code.trim();
  if (!/^\d+$/.test(t)) return undefined;
  return LOCALITY_BY_CODE.get(Number(t));
}

/**
 * Resolve a user-supplied city filter to the set of CBS codes it names.
 * A numeric filter is taken as a code. A name matches any locality whose
 * Hebrew or English name contains it (so "תל אביב" -> 5000 "תל אביב - יפו").
 */
export function resolveCityFilter(filter: string): Set<number> {
  const codes = new Set<number>();
  const t = filter.trim();
  if (/^\d+$/.test(t)) {
    codes.add(Number(t));
    return codes;
  }
  const q = normalizePlace(t);
  if (!q) return codes;
  for (const [code, he, en] of LOCALITIES) {
    if (normalizePlace(he).includes(q) || (en && normalizePlace(en).includes(q))) {
      codes.add(code);
    }
  }
  return codes;
}

/** Does a store's <City> value match the filter? Handles both CBS codes and plain names. */
export function storeMatchesCity(
  cityValue: string,
  address: string,
  filter: string,
  codes: Set<number>
): boolean {
  const c = cityValue.trim();
  if (/^\d+$/.test(c)) {
    if (codes.has(Number(c))) return true;
  } else if (c) {
    const q = normalizePlace(filter);
    if (q && normalizePlace(c).includes(q)) return true;
  }
  const q = normalizePlace(filter);
  return q.length > 0 && normalizePlace(address).includes(q);
}

// ---------------------------------------------------------------------------
// Shufersal helpers -- Shufersal has a clean web interface for browsing files
// ---------------------------------------------------------------------------

/** File type IDs on Shufersal's price transparency site */
const SHUFERSAL_FILE_TYPES: Record<string, string> = {
  all: "0",
  prices: "1",
  pricesfull: "2",
  promos: "3",
  promosfull: "4",
  stores: "5",
};

interface ShufersalFileEntry {
  name: string;
  url: string;
  date: string;
}

/**
 * Parse Shufersal's file listing page to extract download links.
 * The page uses a table with download links in specific columns.
 */
export function parseShufersalFileList(html: string): ShufersalFileEntry[] {
  const entries: ShufersalFileEntry[] = [];

  // Look for direct file download links
  const fileLinks =
    html.match(
      /href="([^"]*(?:\.gz|\.xml)[^"]*)"/gi
    ) ?? [];

  for (const link of fileLinks) {
    const urlMatch = link.match(/href="([^"]*)"/i);
    if (!urlMatch) continue;

    let fileUrl = decodeHtmlEntities(urlMatch[1]);
    if (fileUrl.startsWith("/")) {
      fileUrl = `${SHUFERSAL_ORIGIN}${fileUrl}`;
    }

    const nameMatch = fileUrl.match(/([^/]+\.(?:gz|xml))(?:\?|$)/i);
    const name = nameMatch ? nameMatch[1] : fileUrl;

    const date = parseFileTimestamp(name);

    entries.push({ name, url: fileUrl, date });
  }

  // Also parse table rows which contain file info
  const rows = extractHtmlBlocks(html, "tr");

  for (const row of rows) {
    const linkMatch = row.match(/href="([^"]*FileObject\/UpdateCategory[^"]*)"/i);
    if (!linkMatch) continue;

    const cells = extractHtmlBlocks(row, "td");
    const texts = cells.map((c) => stripTags(c).trim());

    if (texts.length >= 2) {
      let fileUrl = decodeHtmlEntities(linkMatch[1]);
      if (fileUrl.startsWith("/")) {
        fileUrl = `${SHUFERSAL_ORIGIN}${fileUrl}`;
      }
      // Avoid adding duplicates
      if (!entries.some((e) => e.url === fileUrl)) {
        entries.push({
          name: texts[0] || "unknown",
          url: fileUrl,
          date: texts[1] || "unknown",
        });
      }
    }
  }

  return entries;
}

/**
 * Parse PublishPrice-style file listing pages.
 * These pages embed file data in a JavaScript const.
 */
function parsePublishPriceFileList(
  html: string,
  baseUrl: string
): ShufersalFileEntry[] {
  const entries: ShufersalFileEntry[] = [];

  // PublishPrice sites embed: const files = [{name: "...", size: ...}, ...]
  const filesMatch = html.match(/const\s+files\s*=\s*(\[[\s\S]*?\]);/);
  if (!filesMatch) return entries;

  try {
    const files: Array<{ name: string; size?: number }> = JSON.parse(
      filesMatch[1]
    );
    // Also extract the path
    const pathMatch = html.match(
      /const\s+path\s*=\s*['"]([^'"]*)['"]/
    );
    const path = pathMatch ? pathMatch[1] : "";

    for (const file of files) {
      const fileUrl = path
        ? `${baseUrl.replace(/\/$/, "")}/${path}/${file.name}`
        : `${baseUrl.replace(/\/$/, "")}/${file.name}`;

      const date = parseFileTimestamp(file.name);

      entries.push({ name: file.name, url: fileUrl, date });
    }
  } catch {
    // JSON parse failed -- return empty
  }

  return entries;
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerTools(server: McpServer): void {
  // =========================================================================
  // 1. list_chains
  // =========================================================================
  server.tool(
    "list_chains",
    "List all Israeli supermarket chains required to publish prices under the 2014 Food Act, their chain IDs, data feed types, and access URLs. Returns the full registry of 33 chains.",
    {},
    {
      title: "List Israeli Supermarket Chains",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async () => {
      const lines: string[] = [
        "Israeli Supermarket Chains -- Price Transparency Law Registry",
        "=".repeat(60),
        "",
        `Total chains: ${CHAIN_KEYS.length}`,
        "",
        "Legend:",
        "  [WEB]  = HTTP/web access (this MCP can fetch files directly)",
        "  [FTP]  = FTP access at url.retail.publishedprices.co.il",
        "  [PUB]  = PublishPrice web portal",
        "",
      ];

      for (const key of CHAIN_KEYS) {
        const c = CHAINS[key];
        const tag =
          c.dataSource === "web"
            ? "[WEB]"
            : c.dataSource === "publishprice"
              ? "[PUB]"
              : "[FTP]";
        const access = c.directAccess ? "(direct access)" : "(FTP client needed)";

        lines.push(`${tag} ${c.nameEn} / ${c.nameHe}`);
        lines.push(`     Key: ${key}`);
        lines.push(`     Chain ID: ${c.id}`);
        if (c.dataSource === "ftp") {
          lines.push(
            `     FTP: url.retail.publishedprices.co.il (user: ${c.endpoint})`
          );
        } else {
          lines.push(`     URL: ${c.endpoint}`);
        }
        lines.push(`     Access: ${access}`);
        lines.push("");
      }

      lines.push("---");
      lines.push(
        "Data is published daily as XML files containing prices, promotions, and store info."
      );
      lines.push(
        "File types: PriceFull (all products), Price (updates), PromoFull, Promo, Stores"
      );
      lines.push(
        "Community project: https://github.com/OpenIsraeliSupermarkets"
      );
      lines.push(
        "Kaggle dataset: https://www.kaggle.com/datasets/erlichsefi/israeli-supermarkets-2024"
      );

      return {
        content: [{ type: "text", text: lines.join("\n") }],
      };
    }
  );

  // =========================================================================
  // 2. get_chain_files
  // =========================================================================
  server.tool(
    "get_chain_files",
    "List the latest published price/promo/store data files from a specific supermarket chain. Works with web-accessible chains (Shufersal, Yeinot Bitan). Returns file names, download URLs, and dates.",
    {
      chain: z
        .string()
        .describe(
          "Chain key from list_chains (e.g. 'shufersal', 'yeinot_bitan')"
        ),
      file_type: z
        .enum(["all", "prices", "pricesfull", "promos", "promosfull", "stores"])
        .default("all")
        .describe(
          "Type of data file: 'prices' (updates), 'pricesfull' (full snapshot), 'promos', 'promosfull', 'stores', or 'all'"
        ),
      limit: z
        .number()
        .min(1)
        .max(50)
        .default(20)
        .describe("Maximum number of files to return (1-50, default 20)"),
    },
    {
      title: "Get Chain Data Files",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async ({ chain, file_type, limit }) => {
      const chainInfo = CHAINS[chain];
      if (!chainInfo) {
        return {
          content: [
            {
              type: "text",
              text: `Unknown chain: "${chain}". Use list_chains to see available chain keys.`,
            },
          ],
          isError: true,
        };
      }

      if (!chainInfo.directAccess) {
        const scraper = scraperNameFor(chain);
        const lines = [
          `${chainInfo.nameEn} / ${chainInfo.nameHe} uses FTP-based data publishing.`,
          "",
          "This MCP cannot directly access FTP feeds. To access this chain's data:",
          "",
          "1. Use the OpenIsraeliSupermarkets Python scraper:",
          "   python3 -m pip install il-supermarket-scraper",
          ...(scraper
            ? [
                '   from il_supermarket_scarper import ScarpingTask',
                `   ScarpingTask(enabled_scrapers=["${scraper}"]).start()`,
                "   (see the project README for output folder and other options)",
              ]
            : ["   (this chain is not in the scraper's ScraperFactory list; check its README)"]),
          "",
          "2. Or access the Kaggle dataset (updated daily):",
          "   https://www.kaggle.com/datasets/erlichsefi/israeli-supermarkets-2024",
          "",
          `FTP host: url.retail.publishedprices.co.il`,
          `FTP user: ${chainInfo.endpoint}`,
          `FTP password: (empty)`,
          "",
          "The FTP contains .gz-compressed XML files with price, promo, and store data.",
        ];

        return {
          content: [{ type: "text", text: lines.join("\n") }],
        };
      }

      try {
        let entries: ShufersalFileEntry[] = [];

        if (chainInfo.dataSource === "web") {
          // Shufersal-style web portal
          const catId = SHUFERSAL_FILE_TYPES[file_type] ?? "0";
          const url = `${chainInfo.endpoint}FileObject/UpdateCategory?catID=${catId}&storeId=0&sort=Time&sortdir=DESC`;
          const html = await fetchText(url);
          entries = parseShufersalFileList(html);
        } else if (chainInfo.dataSource === "publishprice") {
          // PublishPrice-style portal
          const html = await fetchText(chainInfo.endpoint);
          entries = parsePublishPriceFileList(html, chainInfo.endpoint);

          // Filter by file type if not "all"
          if (file_type !== "all") {
            // Anchor on the type prefix: a plain substring match on "price"
            // would also return every PriceFull file for file_type="prices".
            const typeMap: Record<string, RegExp> = {
              prices: /^price\d/i,
              pricesfull: /^pricefull/i,
              promos: /^promo\d/i,
              promosfull: /^promofull/i,
              stores: /^stores?/i,
            };
            const pattern = typeMap[file_type];
            if (pattern) {
              entries = entries.filter((e) => pattern.test(e.name.split("/").pop() ?? e.name));
            }
          }
        }

        const limited = entries.slice(0, limit);

        if (limited.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: [
                  `No files found for ${chainInfo.nameEn} (${file_type}).`,
                  "",
                  "The chain's price transparency portal may be temporarily unavailable,",
                  "or the page format may have changed.",
                  "",
                  `Try visiting directly: ${chainInfo.endpoint}`,
                ].join("\n"),
              },
            ],
          };
        }

        const lines = [
          `${chainInfo.nameEn} / ${chainInfo.nameHe} -- Published Data Files`,
          "=".repeat(50),
          `File type: ${file_type}`,
          `Showing: ${limited.length} of ${entries.length} files`,
          "",
        ];

        for (const entry of limited) {
          lines.push(`File: ${entry.name}`);
          lines.push(`  Date: ${entry.date}`);
          lines.push(`  URL: ${entry.url}`);
          lines.push("");
        }

        lines.push("---");
        lines.push(
          "Files are .gz-compressed XML; the tools decompress them. Pass a URL to search_products / compare_prices (PriceFull, Price), get_promotions (PromoFull, Promo) or get_store_data (Stores). Shufersal URLs are signed and expire after about an hour."
        );

        return {
          content: [{ type: "text", text: lines.join("\n") }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [
            {
              type: "text",
              text: `Error fetching files for ${chainInfo.nameEn}: ${msg}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // =========================================================================
  // 3. search_products
  // =========================================================================
  server.tool(
    "search_products",
    "Search for products by name or barcode in a supermarket chain's price data XML file. Provide a direct URL to a PriceFull XML file (from get_chain_files) and a search query. Supports Hebrew product names.",
    {
      xml_url: z
        .string()
        .url()
        .describe(
          "Direct URL to a PriceFull or Price XML file (get this from get_chain_files)"
        ),
      query: z
        .string()
        .min(1)
        .describe(
          "Product name (Hebrew or English) or barcode (ItemCode) to search for"
        ),
      limit: z
        .number()
        .min(1)
        .max(100)
        .default(20)
        .describe("Maximum results to return (1-100, default 20)"),
    },
    {
      title: "Search Products",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async ({ xml_url, query, limit }) => {
      try {
        validateUrl(xml_url);
        const xml = await fetchXml(xml_url);
        const items = parsePriceItems(xml);

        if (items.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "No items found in this XML file. The file may be empty or not a PriceFull/Price file (.gz and plain XML are both accepted).",
              },
            ],
          };
        }

        const queryLower = query.toLowerCase();
        const matches = items.filter((item) => {
          const name = (item.ItemName ?? "").toLowerCase();
          const code = (item.ItemCode ?? "").toLowerCase();
          const manufacturer = (item.ManufactureName ?? "").toLowerCase();
          const desc = (
            item.ManufactureItemDescription ?? ""
          ).toLowerCase();

          return (
            name.includes(queryLower) ||
            code.includes(queryLower) ||
            manufacturer.includes(queryLower) ||
            desc.includes(queryLower)
          );
        });

        if (matches.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No products matching "${query}" found in ${items.length} items. Try a broader search term or a different Hebrew spelling.`,
              },
            ],
          };
        }

        const limited = matches.slice(0, limit);

        // Extract chain/store info from XML root
        const chainId =
          extractXmlElements(xml, "ChainId")[0] ?? "unknown";
        const storeId =
          extractXmlElements(xml, "StoreID")[0] ?? "unknown";

        const lines = [
          `Product Search Results for "${query}"`,
          "=".repeat(50),
          `Chain ID: ${chainId}, Store ID: ${storeId}`,
          `Found: ${matches.length} matches (showing ${limited.length})`,
          "",
        ];

        for (const item of limited) {
          const price = item.ItemPrice
            ? `${parseFloat(item.ItemPrice).toFixed(2)} ILS`
            : "N/A";

          lines.push(
            `${item.ItemName ?? "Unknown"} -- ${price}`
          );
          lines.push(`  Barcode: ${item.ItemCode ?? "N/A"}`);
          if (item.ManufactureName && /[\p{L}\p{N}]/u.test(item.ManufactureName)) {
            lines.push(`  Manufacturer: ${item.ManufactureName}`);
          }
          if (item.ManufactureItemDescription && item.ManufactureItemDescription !== item.ItemName) {
            lines.push(
              `  Description: ${item.ManufactureItemDescription}`
            );
          }
          if (item.Quantity && item.UnitOfMeasure) {
            lines.push(
              `  Size: ${item.Quantity} ${item.UnitOfMeasure}`
            );
          }
          if (item.UnitOfMeasurePrice) {
            lines.push(
              `  Unit price: ${parseFloat(item.UnitOfMeasurePrice).toFixed(2)} ILS per unit`
            );
          }
          if (item.PriceUpdateTime) {
            lines.push(`  Price updated: ${item.PriceUpdateTime.replace("T", " ")}`);
          }
          lines.push("");
        }

        return {
          content: [{ type: "text", text: lines.join("\n") }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [
            {
              type: "text",
              text: `Error searching products: ${msg}\n\nMake sure the URL points to a PriceFull or Price file (.gz is fine). Shufersal URLs expire after about an hour; call get_chain_files again for a fresh one.`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // =========================================================================
  // 4. compare_prices
  // =========================================================================
  server.tool(
    "compare_prices",
    "Compare a product's price across multiple XML price files (from different chains or stores). Provide multiple PriceFull XML URLs and a barcode (ItemCode) to compare.",
    {
      xml_urls: z
        .array(z.string().url())
        .min(1)
        .max(10)
        .describe(
          "Array of PriceFull XML file URLs to compare (from different chains/stores)"
        ),
      item_code: z
        .string()
        .min(1)
        .describe(
          "Product barcode (ItemCode) to compare across files. Use search_products to find the code first."
        ),
    },
    {
      title: "Compare Prices Across Chains",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async ({ xml_urls, item_code }) => {
      const results: Array<{
        chainId: string;
        storeId: string;
        itemName: string;
        price: string;
        unitPrice: string;
        updateDate: string;
        url: string;
      }> = [];

      const errors: string[] = [];

      for (const url of xml_urls) {
        try {
          validateUrl(url);
          const xml = await fetchXml(url);
          const items = parsePriceItems(xml);
          const chainId =
            extractXmlElements(xml, "ChainId")[0] ?? "unknown";
          const storeId =
            extractXmlElements(xml, "StoreID")[0] ?? "unknown";

          const match = items.find(
            (item) => item.ItemCode === item_code
          );

          if (match) {
            results.push({
              chainId,
              storeId,
              itemName: match.ItemName ?? "Unknown",
              price: match.ItemPrice ?? "N/A",
              unitPrice: match.UnitOfMeasurePrice ?? "N/A",
              updateDate: match.PriceUpdateTime
                ? match.PriceUpdateTime.replace("T", " ")
                : "N/A",
              url,
            });
          } else {
            errors.push(
              `Product ${item_code} not found in file (chain ${chainId}, store ${storeId})`
            );
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`Error fetching ${url}: ${msg}`);
        }
      }

      if (results.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: [
                `Product ${item_code} not found in any of the ${xml_urls.length} provided files.`,
                "",
                ...errors,
                "",
                "Tips:",
                "- Verify the barcode using search_products first",
                "- Not all products are sold at every chain",
                "- Shufersal URLs expire after about an hour; refresh them with get_chain_files",
              ].join("\n"),
            },
          ],
        };
      }

      // Sort by price ascending
      results.sort((a, b) => {
        const pa = parseFloat(a.price) || Infinity;
        const pb = parseFloat(b.price) || Infinity;
        return pa - pb;
      });

      // Look up chain names
      const chainNameMap: Record<string, string> = {};
      for (const c of Object.values(CHAINS)) {
        chainNameMap[c.id] = `${c.nameEn} / ${c.nameHe}`;
      }

      const lines = [
        `Price Comparison: ${results[0].itemName}`,
        `Barcode: ${item_code}`,
        "=".repeat(50),
        "",
      ];

      const cheapest = parseFloat(results[0].price) || 0;
      const expensive =
        parseFloat(results[results.length - 1].price) || 0;
      if (cheapest > 0 && expensive > 0 && results.length > 1) {
        const savings = ((expensive - cheapest) / expensive) * 100;
        lines.push(
          `Price range: ${cheapest.toFixed(2)} - ${expensive.toFixed(2)} ILS`
        );
        lines.push(
          `Potential savings: ${savings.toFixed(1)}% (${(expensive - cheapest).toFixed(2)} ILS)`
        );
        lines.push("");
      }

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const chainName = chainNameMap[r.chainId] ?? `Chain ${r.chainId}`;
        const price = parseFloat(r.price);
        const priceStr = price ? `${price.toFixed(2)} ILS` : "N/A";
        const marker = i === 0 ? " << CHEAPEST" : "";

        lines.push(
          `${i + 1}. ${chainName} (Store ${r.storeId})`
        );
        lines.push(`   Price: ${priceStr}${marker}`);
        if (r.unitPrice !== "N/A") {
          lines.push(
            `   Unit price: ${parseFloat(r.unitPrice).toFixed(2)} ILS`
          );
        }
        lines.push(`   Updated: ${r.updateDate}`);
        lines.push("");
      }

      if (errors.length > 0) {
        lines.push("---");
        lines.push("Notes:");
        for (const e of errors) {
          lines.push(`  - ${e}`);
        }
      }

      return {
        content: [{ type: "text", text: lines.join("\n") }],
      };
    }
  );

  // =========================================================================
  // 5. get_store_data
  // =========================================================================
  server.tool(
    "get_store_data",
    "Get store locations and details from a chain's Stores XML file. Returns store names, addresses, cities, and IDs. Can filter by city: the files store a numeric CBS locality code in <City> (e.g. 5000 = Tel Aviv - Yafo), so a Hebrew or English city name is mapped to its CBS code(s); a numeric code also works. The filter also matches the street address.",
    {
      xml_url: z
        .string()
        .url()
        .describe(
          "Direct URL to a Stores XML file (get this from get_chain_files with file_type='stores')"
        ),
      city_filter: z
        .string()
        .optional()
        .describe(
          "Optional city filter: Hebrew or English name (e.g. 'תל אביב', 'Haifa') mapped to CBS locality codes, or a CBS code (e.g. '5000')"
        ),
      limit: z
        .number()
        .min(1)
        .max(200)
        .default(50)
        .describe("Maximum stores to return (1-200, default 50)"),
    },
    {
      title: "Get Store Locations",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async ({ xml_url, city_filter, limit }) => {
      try {
        validateUrl(xml_url);
        const xml = await fetchXml(xml_url);
        let stores = extractXmlBlocks(xml, "Store", STORE_FIELDS);

        if (stores.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "No stores found in this file. Make sure the URL points to a Stores file.",
              },
            ],
          };
        }

        const chainId =
          extractXmlElements(xml, "ChainId")[0] ?? "unknown";
        const chainName =
          extractXmlElements(xml, "ChainName")[0] ?? "unknown";

        let matchedLocalities: string[] = [];
        if (city_filter) {
          const codes = resolveCityFilter(city_filter);
          stores = stores.filter((s) =>
            storeMatchesCity(s.City ?? "", s.Address ?? "", city_filter, codes)
          );
          matchedLocalities = [...codes]
            .slice(0, 8)
            .map((c) => {
              const n = LOCALITY_BY_CODE.get(c);
              return n ? `${n.he} (${c})` : String(c);
            });
          if (codes.size > 8) matchedLocalities.push(`+${codes.size - 8} more`);
        }

        const limited = stores.slice(0, limit);

        const lines = [
          `Store Locations: ${chainName}`,
          `Chain ID: ${chainId}`,
          "=".repeat(50),
          city_filter ? `Filtered by: "${city_filter}"` : "",
          city_filter
            ? `CBS localities matched: ${matchedLocalities.length ? matchedLocalities.join(", ") : "none (address match only)"}`
            : "",
          `Found: ${stores.length} stores (showing ${limited.length})`,
          "",
        ].filter(Boolean);

        for (const store of limited) {
          lines.push(
            `Store #${store.StoreID ?? "?"}: ${store.StoreName ?? "Unknown"}`
          );
          if (store.Address) {
            lines.push(`  Address: ${store.Address}`);
          }
          if (store.City) {
            const loc = localityName(store.City);
            lines.push(
              loc
                ? `  City: ${loc.he}${loc.en ? ` / ${loc.en}` : ""} (CBS ${store.City})`
                : `  City: ${store.City}`
            );
          }
          if (store.ZIPCode) {
            lines.push(`  ZIP: ${store.ZIPCode}`);
          }
          if (store.StoreType) {
            lines.push(`  Type: ${store.StoreType}`);
          }
          lines.push("");
        }

        return {
          content: [{ type: "text", text: lines.join("\n") }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [
            {
              type: "text",
              text: `Error fetching store data: ${msg}\n\nMake sure the URL points to a Stores file (.gz is fine).`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // =========================================================================
  // 6. get_promotions
  // =========================================================================
  server.tool(
    "get_promotions",
    "Get current promotions and sales from a chain's Promo XML file. Returns promotion descriptions, discount details, validity dates, and applicable products.",
    {
      xml_url: z
        .string()
        .url()
        .describe(
          "Direct URL to a PromoFull or Promo XML file (from get_chain_files with file_type='promos' or 'promosfull')"
        ),
      query: z
        .string()
        .optional()
        .describe(
          "Optional filter: text in the promotion description (Hebrew or English), or an exact product barcode (ItemCode)"
        ),
      limit: z
        .number()
        .min(1)
        .max(100)
        .default(30)
        .describe("Maximum promotions to return (1-100, default 30)"),
    },
    {
      title: "Get Promotions",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async ({ xml_url, query, limit }) => {
      try {
        validateUrl(xml_url);
        const xml = await fetchXml(xml_url);
        const promos = parsePromotions(xml);

        if (promos.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: "No promotions found in this file. Make sure the URL points to a PromoFull or Promo file.",
              },
            ],
          };
        }

        const chainId =
          extractXmlElements(xml, "ChainId")[0] ?? "unknown";
        const storeId =
          extractXmlElements(xml, "StoreID")[0] ?? "unknown";

        let filtered = promos;
        if (query) {
          const q = query.toLowerCase().trim();
          filtered = promos.filter(
            (p) =>
              p.description.toLowerCase().includes(q) ||
              p.items.some((i) => i.ItemCode === q)
          );
        }

        const limited = filtered.slice(0, limit);

        const lines = [
          `Promotions`,
          `Chain ID: ${chainId}, Store ID: ${storeId}`,
          "=".repeat(50),
          query ? `Search filter: "${query}"` : "",
          `Found: ${filtered.length} promotions (showing ${limited.length})`,
          "",
        ].filter(Boolean);

        for (const promo of limited) {
          lines.push(...formatPromotion(promo));
          lines.push("");
        }

        lines.push("---");
        lines.push(
          "Use search_products with the item codes above to get product names and prices."
        );

        return {
          content: [{ type: "text", text: lines.join("\n") }],
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [
            {
              type: "text",
              text: `Error fetching promotions: ${msg}\n\nMake sure the URL points to a PromoFull or Promo file (.gz is fine).`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // =========================================================================
  // 7. get_xml_schema_info
  // =========================================================================
  server.tool(
    "get_xml_schema_info",
    "Get documentation about the Israeli supermarket XML data schema, file types, and field definitions. Useful for understanding what data is available before querying.",
    {},
    {
      title: "XML Schema Reference",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async () => {
      const lines = [
        "Israeli Supermarket Price Transparency -- Data Schema Reference",
        "=".repeat(60),
        "",
        "Background:",
        "Under Israel's 2014 Food Act (Price Transparency in the Food Industry),",
        "all supermarket chains with 3+ stores must publish product prices as",
        "XML files daily. This data is publicly accessible.",
        "",
        "FILE TYPES",
        "-".repeat(40),
        "",
        "1. PriceFull -- Complete product catalog with all current prices",
        "   Updated: Usually daily (full snapshot)",
        "   XML root: <Items>",
        "",
        "2. Price -- Incremental price updates since last PriceFull",
        "   Updated: Multiple times per day",
        "   XML root: <Items>",
        "",
        "3. PromoFull -- Complete list of all active promotions",
        "   Updated: Usually daily",
        "   XML root: <Promotions>",
        "",
        "4. Promo -- Incremental promotion updates",
        "   Updated: Multiple times per day",
        "   XML root: <Promotions>",
        "",
        "5. Stores -- Store locations and details",
        "   Updated: Periodically",
        "   XML root: <Stores> or <SubChains>",
        "",
        "PRICE FILE FIELDS (per <Item>)",
        "-".repeat(40),
        ...PRICE_ITEM_FIELDS.map((f) => `  - ${f}`),
        "",
        "Key fields explained:",
        "  ItemCode = Barcode / EAN-13",
        "  ItemName = Product name (Hebrew)",
        "  ItemPrice = Price in ILS (New Israeli Shekel)",
        "  UnitOfMeasurePrice = Price per standard unit (for comparison)",
        "  bIsWeighted = 1 if sold by weight",
        "  QtyInPackage = Units per package",
        "  ItemStatus = status code (often empty; meaning not documented in the files)",
        "  PriceUpdateTime = when the shelf price last changed (ISO datetime)",
        "",
        "PROMOTION FILE FIELDS (per <Promotion>)",
        "-".repeat(40),
        ...PROMO_FIELDS.map((f) => `  - ${f}`),
        "",
        "  Nested: <Groups><Group> with " + PROMO_GROUP_FIELDS.join(", "),
        "  and <PromotionItems><PromotionItem> with:",
        ...PROMO_ITEM_FIELDS.map((f) => `  - ${f}`),
        "",
        "  DiscountRate = percent off in plain units (5 = 5%, 32.20 = 32.2%)",
        "  DiscountedPrice = total promo price for MinQty units (MinQty 2, 8.00 = 2 for 8 ILS)",
        "  DiscountRate 100 with DiscountedPrice 0 = free item",
        "  ClubID '0' = all customers (Shufersal writes '0 - כלל הלקוחות')",
        "  RewardType / DiscountType are numeric codes; their meaning is not",
        "  documented in the files and this server does not interpret them.",
        "",
        "STORE FILE FIELDS (per <Store>)",
        "-".repeat(40),
        ...STORE_FIELDS.map((f) => `  - ${f}`),
        "",
        "  City = numeric CBS locality code (e.g. 5000 = תל אביב - יפו, 4000 = חיפה)",
        "  in both Shufersal and Carrefour/Yeinot Bitan files. get_store_data maps",
        "  city names to these codes using the CBS localities list on data.gov.il.",
        "  Carrefour's Stores file is UTF-16 encoded; it is decoded automatically.",
        "",
        "ROOT-LEVEL FIELDS",
        "-".repeat(40),
        "  Price/Promo files: ChainID, SubChainID, StoreID, BikoretNo",
        "  Stores files: ChainID, ChainName, LastUpdateDate, LastUpdateTime, SubChains",
        "",
        "FILE NAMING CONVENTION",
        "-".repeat(40),
        "  {Type}{ChainID}-{SubChainID}-{StoreID}-{YYYYMMDD}-{HHMMSS}.gz",
        "  Example: PriceFull7290027600007-001-357-20261129-034000.gz",
        "  - PriceFull = file type",
        "  - 7290027600007 = chain ID (Shufersal)",
        "  - 001 = sub-chain, 357 = store ID",
        "  - 20261129-034000 = 2026-11-29 03:40:00",
        "  Stores files omit the store: Stores7290027600007-000-20261129-020101",
        "  Some older Cerberus FTP files use {Type}{ChainID}-{StoreID}-{YYYYMMDDHHmm},",
        "  e.g. pricefull7290058140886-039-202610120515.gz",
        "",
        "DATA SOURCES",
        "-".repeat(40),
        "  Web portals: Shufersal, PublishPrice-based chains",
        "  FTP: url.retail.publishedprices.co.il (most chains)",
        "  Kaggle (aggregated): erlichsefi/israeli-supermarkets-2024",
        "  Python scraper: pip install il-supermarket-scraper",
      ];

      return {
        content: [{ type: "text", text: lines.join("\n") }],
      };
    }
  );

}
