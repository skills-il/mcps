/**
 * Israel Railways API client.
 * Uses the rail.co.il internal API (same endpoints that power the official website).
 */

const API_HOST = "https://rail-api.rail.co.il";
const API_BASE = `${API_HOST}/rjpa/api/v1`;
// Service updates live on the "common" API (same host and key). The old
// rjpa timetable/generalMessages endpoint returns 404 since late 2026.
const UPDATES_URL = `${API_HOST}/common/api/v1/railupdates/`;
// Public key from rail.co.il website JavaScript; overridable via env var if rotated
const API_KEY =
  process.env.ISRAEL_RAILWAYS_API_KEY ?? "5e64d66cf03f4547bcac5de2de06b566";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

export interface TrainLeg {
  trainNumber: number;
  originStation: string;
  destinationStation: string;
  departureTime: string;
  arrivalTime: string;
  originPlatform: number;
  destPlatform: number;
  occupancy: number | null;
  stopStations: StopStation[];
}

export interface StopStation {
  stationId: string;
  arrivalTime: string;
  departureTime: string;
  platform: number;
}

export interface Route {
  departureTime: string;
  arrivalTime: string;
  trains: TrainLeg[];
}

export interface ServiceUpdate {
  id: string;
  date: string;
  header: string;
  content: string;
  link: string | null;
  linkText: string | null;
  stations: string[];
  updateType: string;
}

let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL_MS = 500;

async function throttle(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < MIN_REQUEST_INTERVAL_MS) {
    await new Promise((resolve) =>
      setTimeout(resolve, MIN_REQUEST_INTERVAL_MS - elapsed)
    );
  }
  lastRequestTime = Date.now();
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Israel Railways API returned ${response.status}. The API key may have been rotated. Set ISRAEL_RAILWAYS_API_KEY or check for updates at https://github.com/skills-il/mcps`
      );
    }
    throw new Error(
      `Israel Railways API returned status ${response.status}: ${response.statusText}`
    );
  }
  return response.json() as Promise<T>;
}

async function railRequest<T>(
  endpoint: string,
  body: Record<string, unknown>
): Promise<T> {
  await throttle();
  const response = await fetch(`${API_BASE}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "ocp-apim-subscription-key": API_KEY,
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  return parseResponse<T>(response);
}

function formatDateParam(dateStr: string): string {
  // API expects YYYY-MM-DD
  return dateStr;
}

function formatTimeParam(hour: string): string {
  // API expects HH:MM
  return hour;
}

interface SearchTrainResponse {
  result: {
    travels: Array<{
      departureTime: string;
      arrivalTime: string;
      trains: Array<{
        trainNumber: number;
        orignStation: number; // sic: typo in Israel Railways API response
        destinationStation: number;
        departureTime: string;
        arrivalTime: string;
        originPlatform: number;
        destPlatform: number;
        predictedPctLoad: number;
        stopStations: Array<{
          stationId: number;
          arrivalTime: string;
          departureTime: string;
          platform: number;
        }>;
      }>;
    }>;
    numOfResultsToShow: number;
    startFromIndex: number;
  };
}

export async function searchRoutes(
  fromStation: string,
  toStation: string,
  date: string,
  hour: string
): Promise<Route[]> {
  const data = await railRequest<SearchTrainResponse>(
    "timetable/searchTrain",
    {
      fromStation,
      toStation,
      date: formatDateParam(date),
      hour: formatTimeParam(hour),
      scheduleType: "ByDeparture",
      systemType: "2",
      languageId: "English",
    }
  );

  const result = data.result;
  const start = result.startFromIndex ?? 0;
  const travels = result.travels ?? [];
  const count = result.numOfResultsToShow ?? travels.length;
  const sliced = count > 0 ? travels.slice(start, start + count) : [];

  return sliced.map((t) => ({
    departureTime: t.departureTime,
    arrivalTime: t.arrivalTime,
    trains: t.trains.map((tr) => ({
      trainNumber: tr.trainNumber,
      originStation: String(tr.orignStation),
      destinationStation: String(tr.destinationStation),
      departureTime: tr.departureTime,
      arrivalTime: tr.arrivalTime,
      originPlatform: tr.originPlatform,
      destPlatform: tr.destPlatform,
      occupancy: tr.predictedPctLoad,
      stopStations: (tr.stopStations || []).map((ss) => ({
        stationId: String(ss.stationId),
        arrivalTime: ss.arrivalTime,
        departureTime: ss.departureTime,
        platform: ss.platform,
      })),
    })),
  }));
}

interface RailUpdatesResponse {
  result: Array<{
    updateId: string;
    date: string;
    updateHeader: string;
    updateContent: string;
    updateLink: string | null;
    stations: Array<string | number> | null;
    linkText: string | null;
    updateType: string;
  }> | null;
}

export async function getServiceUpdates(
  language: "English" | "Hebrew" = "English"
): Promise<ServiceUpdate[]> {
  await throttle();
  const url = `${UPDATES_URL}?LanguageId=${language}&SystemType=1`;
  const response = await fetch(url, {
    headers: {
      "ocp-apim-subscription-key": API_KEY,
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(15_000),
  });
  const data = await parseResponse<RailUpdatesResponse>(response);

  return (data.result || []).map((u) => ({
    id: String(u.updateId),
    date: u.date,
    header: (u.updateHeader ?? "").trim(),
    content: u.updateContent ?? "",
    link: u.updateLink || null,
    linkText: u.linkText || null,
    stations: (u.stations || []).map(String),
    updateType: u.updateType,
  }));
}
