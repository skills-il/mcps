/**
 * HTTP client with rate limiting for fetching Israeli supermarket price data.
 *
 * Data sources:
 * - Shufersal: https://prices.shufersal.co.il/ (web scraping, HTML pages)
 * - PublishPrice-based chains: e.g. https://prices.carrefour.co.il/ (web)
 * - Cerberus-based chains: FTP at url.retail.publishedprices.co.il
 *
 * This client handles the web-based sources. FTP-based chains are documented
 * but not directly accessed (they require FTP protocol support).
 */

import { gunzipSync } from "node:zlib";

const REQUEST_INTERVAL_MS = 1500;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;
const MAX_RESPONSE_SIZE = 10 * 1024 * 1024; // 10MB

let lastRequestTime = 0;

async function rateLimitedWait(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  const waitMs = REQUEST_INTERVAL_MS - elapsed;
  if (waitMs > 0) {
    await new Promise((resolve) =>
      setTimeout(resolve, waitMs)
    );
  }
  lastRequestTime = Date.now();
}

export async function fetchWithRateLimit(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  await rateLimitedWait();

  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      if (attempt > 0) {
        await rateLimitedWait();
      }

      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          "User-Agent":
            "supermarket-prices-mcp/1.0 (Israeli Price Transparency MCP Server)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "he-IL,he;q=0.9,en;q=0.8",
          ...options.headers,
        },
      });

      clearTimeout(timeout);

      if (!response.ok && response.status >= 500 && attempt < MAX_RETRIES) {
        lastError = new Error(
          `HTTP ${response.status}: ${response.statusText}`
        );
        continue;
      }

      return response;
    } catch (err) {
      clearTimeout(timeout);
      lastError =
        err instanceof Error ? err : new Error(String(err));

      if (attempt < MAX_RETRIES) {
        continue;
      }
    }
  }

  throw lastError ?? new Error("Request failed after retries");
}

/** Read a response body, transparently unzipping .gz price files.
 *  The Israeli price feeds serve gzip as the FILE FORMAT (not Content-Encoding),
 *  so fetch() hands back raw gzip bytes; detect the magic bytes and inflate. */
async function decodeBody(response: Response, what: string): Promise<string> {
  const declared = parseInt(response.headers.get("content-length") || "0", 10);
  if (declared > MAX_RESPONSE_SIZE) {
    throw new Error(`Response too large: ${declared} bytes exceeds ${MAX_RESPONSE_SIZE} byte limit`);
  }
  let buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_RESPONSE_SIZE) {
    throw new Error(`Response too large: ${buffer.byteLength} bytes exceeds ${MAX_RESPONSE_SIZE} byte limit`);
  }
  // gzip magic bytes 0x1f 0x8b -> inflate before decoding (zip-bomb guard re-checks size)
  if (buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) {
    // maxOutputLength stops a gzip bomb before it is fully inflated into memory.
    try {
      buffer = gunzipSync(buffer, { maxOutputLength: MAX_RESPONSE_SIZE + 1 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") {
        throw new Error(`Decompressed ${what} too large: exceeds ${MAX_RESPONSE_SIZE} byte limit`);
      }
      throw e;
    }
    if (buffer.byteLength > MAX_RESPONSE_SIZE) {
      throw new Error(`Decompressed ${what} too large: ${buffer.byteLength} bytes exceeds ${MAX_RESPONSE_SIZE} byte limit`);
    }
  }
  return decodeText(buffer);
}

/** Decode bytes honouring a UTF-16 / UTF-8 byte-order mark. Carrefour's Stores
 *  file is published as UTF-16LE (BOM FF FE), not UTF-8, so a fixed UTF-8
 *  decoder turns it into garbage. */
export function decodeText(buffer: Uint8Array): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(buffer.subarray(2));
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(buffer.subarray(2));
  }
  return new TextDecoder("utf-8").decode(buffer);
}

export async function fetchText(url: string): Promise<string> {
  const response = await fetchWithRateLimit(url);
  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} fetching ${url}: ${response.statusText}`
    );
  }
  return decodeBody(response, url);
}

export async function fetchXml(url: string): Promise<string> {
  const response = await fetchWithRateLimit(url, {
    headers: {
      Accept: "application/xml,text/xml;q=0.9,*/*;q=0.8",
    },
  });
  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} fetching XML from ${url}: ${response.statusText}`
    );
  }
  return decodeBody(response, url);
}

/**
 * Find the next opening tag `<name` whose name ends exactly there (followed by
 * `>`, `/` or whitespace). A bare indexOf would let `<Promotion` match
 * `<Promotions>` / `<PromotionID>`, and `<PromotionStartDate` match
 * `<PromotionStartDateTime>`. `lower` must be the lower-cased source and
 * `name` lower-case.
 */
function findOpenTag(lower: string, name: string, from: number): number {
  const open = `<${name}`;
  let pos = from;
  while (true) {
    const i = lower.indexOf(open, pos);
    if (i === -1) return -1;
    const next = lower.charAt(i + open.length);
    if (next === ">" || next === "/" || next === " " || next === "\t" || next === "\n" || next === "\r") {
      return i;
    }
    pos = i + open.length;
  }
}

/**
 * Parse a simple XML string to extract values for given tag names (exact,
 * case-insensitive). Self-closing tags (`<PromotionStartHour />`) yield "".
 * This is a lightweight parser for the standardized Israeli supermarket XML format.
 * It does not depend on any XML library - the format is well-defined by government regulation.
 */
export function extractXmlElements(
  xml: string,
  tagName: string
): string[] {
  const results: string[] = [];
  const lowerXml = xml.toLowerCase();
  const name = tagName.toLowerCase();
  const closeTag = `</${name}>`;
  let pos = 0;

  while (pos < lowerXml.length) {
    const start = findOpenTag(lowerXml, name, pos);
    if (start === -1) break;
    const gtPos = xml.indexOf(">", start);
    if (gtPos === -1) break;
    if (xml.charAt(gtPos - 1) === "/") {
      results.push("");
      pos = gtPos + 1;
      continue;
    }
    const contentStart = gtPos + 1;
    const end = lowerXml.indexOf(closeTag, contentStart);
    if (end === -1) break;
    results.push(xml.slice(contentStart, end).trim());
    pos = end + closeTag.length;
  }

  return results;
}

/**
 * Return the raw inner content of each repeated `<blockTag>` element
 * (exact tag match, so `Promotion` never matches `<Promotions>`).
 */
export function extractXmlBlockContents(xml: string, blockTag: string): string[] {
  const results: string[] = [];
  const lowerXml = xml.toLowerCase();
  const name = blockTag.toLowerCase();
  const closeTag = `</${name}>`;
  let pos = 0;

  while (pos < lowerXml.length) {
    const start = findOpenTag(lowerXml, name, pos);
    if (start === -1) break;
    const gtPos = xml.indexOf(">", start);
    if (gtPos === -1) break;
    if (xml.charAt(gtPos - 1) === "/") {
      pos = gtPos + 1;
      continue;
    }
    const contentStart = gtPos + 1;
    const end = lowerXml.indexOf(closeTag, contentStart);
    if (end === -1) break;
    results.push(xml.slice(contentStart, end));
    pos = end + closeTag.length;
  }

  return results;
}

/**
 * Extract repeated XML blocks (e.g., <Item>...</Item>) and parse their child elements.
 */
export function extractXmlBlocks(
  xml: string,
  blockTag: string,
  fields: string[]
): Record<string, string>[] {
  const results: Record<string, string>[] = [];
  for (const blockContent of extractXmlBlockContents(xml, blockTag)) {
    const record: Record<string, string> = {};
    for (const field of fields) {
      const vals = extractXmlElements(blockContent, field);
      if (vals.length > 0) {
        record[field] = vals[0];
      }
    }
    if (Object.keys(record).length > 0) {
      results.push(record);
    }
  }
  return results;
}

/**
 * Extract blocks between matching open/close HTML/XML tags using string search.
 * Returns the full outer content of each block (including nested tags).
 */
export function extractHtmlBlocks(html: string, tagName: string): string[] {
  const results: string[] = [];
  const lowerHtml = html.toLowerCase();
  const name = tagName.toLowerCase();
  const closeTag = `</${name}>`;
  let pos = 0;

  while (pos < lowerHtml.length) {
    const start = findOpenTag(lowerHtml, name, pos);
    if (start === -1) break;
    const gtPos = html.indexOf(">", start);
    if (gtPos === -1) break;
    const contentStart = gtPos + 1;
    const end = lowerHtml.indexOf(closeTag, contentStart);
    if (end === -1) break;
    results.push(html.slice(start, end + closeTag.length));
    pos = end + closeTag.length;
  }

  return results;
}

/**
 * Strip all HTML/XML tags from a string using a char-walker (no regex).
 */
export function stripTags(html: string): string {
  let result = "";
  let inTag = false;
  for (let i = 0; i < html.length; i++) {
    if (html[i] === "<") inTag = true;
    else if (html[i] === ">") inTag = false;
    else if (!inTag) result += html[i];
  }
  return result;
}
