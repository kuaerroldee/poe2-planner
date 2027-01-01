import { formatTradeItemForPob2 } from "./pob2-item-text";
import { isSafePoeCdnUrl } from "../../shared/constants";
import { validPoeSession } from "../../shared/setup-api";
import { extractStatContribution } from "../pob/diff/stats";
import { TradeRateLimiter, isCloudflareChallenge } from "./rate-limiter";
import type {
  EconomyRatesSnapshot,
  RawSlotSearchResponse,
  TradeCatalogSnapshot,
  TradeCatalogStatEntry,
  TradeListingOffer,
  TradeSearchQueryPayload,
  TradeStatKey
} from "./types";

export const TRADE2_ORIGIN = "https://www.pathofexile.com";
const POE_NINJA_ORIGIN = "https://poe.ninja";
export const DEFAULT_TRADE_USER_AGENT = "POE2Planner/0.1 (local desktop build planner)";
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const FETCH_BATCH_SIZE = 10;
const MAX_FETCH_IDS = 30;
const ECONOMY_CATEGORIES = ["Currency", "Delirium", "Runes", "SoulCores"] as const;

export class TradeAuthError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "TradeAuthError";
  }
}

export interface Trade2ClientOptions {
  fetchFn?: typeof fetch;
  sessionFetchFn?: typeof fetch;
  hasBrowserSession?: () => boolean;
  rateLimiter?: TradeRateLimiter;
  economyRateLimiter?: TradeRateLimiter;
  getSession?: () => string | undefined;
  requestTimeoutMs?: number;
  clock?: () => Date;
  userAgent?: string;
}

function scrubSessionText(text: string, session: string | null): string {
  let clean = text.replace(/POESESSID=[^\s;,"')]+/gi, "POESESSID=<REDACTED>");
  if (session && session.length >= 8) {
    clean = clean.replaceAll(session, "<REDACTED>");
  }
  return clean;
}

function extractErrorDetail(error: unknown, session: string | null): string {
  const err = error as { code?: unknown; message?: unknown; cause?: unknown } | null;
  const cause = err?.cause as { code?: unknown; message?: unknown } | null | undefined;
  const code =
    typeof cause?.code === "string" && cause.code
      ? cause.code
      : typeof err?.code === "string" && err.code
        ? err.code
        : "";
  const rawMessage =
    typeof cause?.message === "string" && cause.message
      ? cause.message
      : typeof err?.message === "string" && err.message
        ? err.message
        : "network error";
  const safeMessage = scrubSessionText(rawMessage, session).slice(0, 160);
  return code && !safeMessage.includes(code) ? `${code}: ${safeMessage}` : safeMessage;
}

async function readTradeErrorDetail(response: Response, session: string | null): Promise<string> {
  try {
    const json = asRecord(await response.json());
    const nested = asRecord(json?.error);
    const message = typeof nested?.message === "string" ? nested.message.trim() : "";
    return message ? scrubSessionText(message, session).slice(0, 160) : "";
  } catch {
    return "";
  }
}

const CURRENCY_ALIASES: Record<string, string> = {
  ex: "exalted",
  exalted: "exalted",
  "exalted-orb": "exalted",
  div: "divine",
  divine: "divine",
  "divine-orb": "divine",
  chaos: "chaos",
  "chaos-orb": "chaos",
  regal: "regal",
  "regal-orb": "regal",
  alchemy: "alchemy",
  "orb-of-alchemy": "alchemy",
  mirror: "mirror",
  "mirror-of-kalandra": "mirror"
};

export function normalizeCurrencyKey(currency: string): string {
  const lower = currency.trim().toLowerCase();
  return CURRENCY_ALIASES[lower] ?? lower;
}

export function normalizePriceToExalted(
  amount: number | null,
  currency: string,
  rates: EconomyRatesSnapshot | null,
  allowExaltedWithoutRates = false
): number | null {
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return null;
  const key = normalizeCurrencyKey(currency);
  if (!rates) return allowExaltedWithoutRates && key === "exalted" ? roundNumber(amount) : null;
  const direct = rates.ratesInExalted[key] ?? rates.ratesInExalted[currency.trim().toLowerCase()];
  if (typeof direct !== "number" || !Number.isFinite(direct) || direct <= 0) {
    return null;
  }
  return Number((amount * direct).toFixed(2));
}

function roundNumber(value: number): number {
  return Number(value.toFixed(2));
}

export function parseOfferMods(modLines: string[]): Partial<Record<TradeStatKey, number>> {
  const mods: Partial<Record<TradeStatKey, number>> = {};
  const joined = modLines.join("\n");
  const core = extractStatContribution(joined);

  if (core.fireResist) mods.fire = core.fireResist;
  if (core.coldResist) mods.cold = core.coldResist;
  if (core.lightningResist) mods.lightning = core.lightningResist;
  if (core.chaosResist) mods.chaos = core.chaosResist;
  if (core.str) mods.str = core.str;
  if (core.dex) mods.dex = core.dex;
  if (core.int) mods.int = core.int;
  if (core.spirit) mods.spirit = core.spirit;

  for (const rawLine of modLines) {
    const line = rawLine.replace(/\{[^}]+\}/g, " ").trim();
    const life = /([+-]?\d+)\s+to\s+maximum\s+Life\b/i.exec(line);
    if (life) mods.life = (mods.life ?? 0) + Number(life[1]);

    const es = /([+-]?\d+)\s+to\s+maximum\s+Energy\s+Shield\b/i.exec(line);
    if (es) mods.es = (mods.es ?? 0) + Number(es[1]);

    const evasion = /([+-]?\d+)\s+to\s+Evasion\s+Rating\b/i.exec(line);
    if (evasion) mods.evasion = (mods.evasion ?? 0) + Number(evasion[1]);

    const speed = /([+-]?\d+(?:\.\d+)?)\s*%\s+increased\s+Attack\s+Speed\b/i.exec(line);
    if (speed) mods.speed = roundNumber((mods.speed ?? 0) + Number(speed[1]));

    const crit = /([+-]?\d+(?:\.\d+)?)\s*%\s+(?:increased\s+)?Critical\s+(?:Hit|Strike)\s+Chance\b/i.exec(line);
    if (crit) mods.crit = roundNumber((mods.crit ?? 0) + Number(crit[1]));

    const mult = /([+-]?\d+(?:\.\d+)?)\s*%\s+(?:increased\s+)?Critical\s+Damage\s+Bonus\b/i.exec(line);
    if (mult) mods.multiplier = roundNumber((mods.multiplier ?? 0) + Number(mult[1]));

    const recoup = /([+-]?\d+(?:\.\d+)?)\s*%\s+of\s+Damage\s+taken\s+Recouped\s+as\s+Life\b/i.exec(line);
    if (recoup) mods.recoup = roundNumber((mods.recoup ?? 0) + Number(recoup[1]));

    const physFlat = /Adds\s+(\d+)\s+to\s+(\d+)\s+Physical\s+Damage\b/i.exec(line);
    if (physFlat) {
      const avg = (Number(physFlat[1]) + Number(physFlat[2])) / 2;
      mods.physical = roundNumber((mods.physical ?? 0) + avg);
    }
  }

  return mods;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseOpenSockets(item: Record<string, unknown>): number {
  const sockets = asArray(item.sockets);
  if (sockets.length === 0) return 0;
  const socketedCount = asArray(item.socketedItems).length;
  return Math.max(0, sockets.length - socketedCount);
}

function parseModLines(item: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const field of ["enchantMods", "implicitMods", "runeMods", "explicitMods", "fracturedMods", "craftedMods"] as const) {
    for (const entry of asArray(item[field])) {
      if (typeof entry === "string" && entry.trim()) {
        out.push(entry.trim());
      }
    }
  }
  return out;
}

function parseRawOffer(
  rawEntry: unknown,
  league: string,
  searchId: string | null,
  rates: EconomyRatesSnapshot | null
): TradeListingOffer | null {
  const entry = asRecord(rawEntry);
  if (!entry) return null;
  const id = typeof entry.id === "string" ? entry.id : "";
  const listing = asRecord(entry.listing);
  const item = asRecord(entry.item);
  if (!id || !listing || !item) return null;

  const price = asRecord(listing.price);
  const priceAmount =
    typeof price?.amount === "number" && Number.isFinite(price.amount) && price.amount > 0
      ? price.amount
      : null;
  const priceCurrency = typeof price?.currency === "string" ? price.currency : "";
  const method = typeof listing.method === "string" ? listing.method.toLowerCase() : "";
  const status = typeof listing.status === "string" ? listing.status.toLowerCase() : "";
  const hasMerchantFee =
    typeof listing.fee === "number" && Number.isFinite(listing.fee) && listing.fee > 0;
  const inPerson =
    method !== "instant" &&
    method !== "securable" &&
    status !== "securable" &&
    !hasMerchantFee;

  const account = asRecord(listing.account);
  const seller = typeof account?.name === "string" ? account.name : "Unknown seller";
  const whisper = typeof listing.whisper === "string" ? listing.whisper : "";

  const name = typeof item.name === "string" ? item.name.trim() : "";
  const baseType =
    typeof item.baseType === "string" && item.baseType.trim()
      ? item.baseType.trim()
      : typeof item.typeLine === "string"
        ? item.typeLine.trim()
        : "";

  const itemLevel =
    typeof item.ilvl === "number" && Number.isFinite(item.ilvl) ? Math.max(0, Math.floor(item.ilvl)) : 0;
  const corrupted = Boolean(item.corrupted);
  const rawIcon = typeof item.icon === "string" ? item.icon.trim() : "";
  const iconUrl = rawIcon && isSafePoeCdnUrl(rawIcon) ? rawIcon : null;
  const modLines = parseModLines(item);
  const mods = parseOfferMods(modLines);

  const extended = asRecord(item.extended);
  const pdps = typeof extended?.pdps === "number" && Number.isFinite(extended.pdps) ? extended.pdps : null;
  if (pdps !== null && pdps > 0) {
    mods.physical = roundNumber(pdps);
  }

  const tradeUrl = buildTradeUrl(league, searchId);

  return {
    id,
    name: name || baseType || "Unnamed item",
    baseType,
    itemLevel,
    corrupted,
    inPerson,
    seller,
    priceAmount,
    priceCurrency,
    normalizedPriceEx: normalizePriceToExalted(priceAmount, priceCurrency, rates),
    openSockets: parseOpenSockets(item),
    iconUrl,
    mods,
    modLines,
    pob2Text: formatTradeItemForPob2(item) ?? undefined,
    dpsDelta: null,
    ehpDelta: null,
    whisper,
    tradeUrl
  };
}

function buildTradeUrl(league: string, searchId: string | null): string {
  const root = `${TRADE2_ORIGIN}/trade2/search/poe2/${encodeURIComponent(league)}`;
  return searchId ? `${root}/${encodeURIComponent(searchId)}` : root;
}

export class Trade2Client {
  private readonly fetchFn: typeof fetch;
  private readonly sessionFetchFn?: typeof fetch;
  private readonly hasBrowserSession?: () => boolean;
  private readonly rateLimiter: TradeRateLimiter;
  private readonly economyRateLimiter: TradeRateLimiter;
  private readonly getSession?: () => string | undefined;
  private readonly requestTimeoutMs: number;
  private readonly clock: () => Date;
  private readonly userAgent: string;
  private leagueRequest: Promise<string[]> | null = null;

  constructor(options: Trade2ClientOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.sessionFetchFn = options.sessionFetchFn;
    this.hasBrowserSession = options.hasBrowserSession;
    this.rateLimiter = options.rateLimiter ?? new TradeRateLimiter();
    this.economyRateLimiter = options.economyRateLimiter ?? new TradeRateLimiter();
    this.getSession = options.getSession;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.clock = options.clock ?? (() => new Date());
    this.userAgent = options.userAgent ?? DEFAULT_TRADE_USER_AGENT;
  }

  private useBrowserSession(): boolean {
    try {
      return Boolean(this.sessionFetchFn && this.hasBrowserSession?.());
    } catch {
      return false;
    }
  }

  private defaultHeaders(): Record<string, string> {
    return {
      Accept: "application/json",
      "User-Agent": this.userAgent
    };
  }

  private validSession(): string | null {
    try {
      const value = this.getSession?.();
      return typeof value === "string" && validPoeSession(value) ? value : null;
    } catch {
      return null;
    }
  }

  private sessionInit(): {
    headers: Record<string, string>;
    redirect?: RequestRedirect;
    session: string | null;
  } {
    const session = this.validSession();
    if (!session) return { headers: this.defaultHeaders(), session: null };
    return {
      headers: { ...this.defaultHeaders(), Cookie: `POESESSID=${session}` },
      redirect: "error",
      session
    };
  }

  private async scheduleRequest<T>(
    limiter: TradeRateLimiter,
    scope: string,
    url: string,
    init: RequestInit,
    label: string,
    consume: (response: Response) => Promise<T>,
    options: { signal?: AbortSignal; session?: string | null; timeoutMs?: number; fetchFn?: typeof fetch } = {}
  ): Promise<T> {
    const { signal, session = null, timeoutMs = this.requestTimeoutMs, fetchFn = this.fetchFn } = options;
    const attempt: { timedOut: boolean; release: () => void } = {
      timedOut: false,
      release: () => undefined
    };
    let response: Response;
    try {
      response = await limiter.schedule(
        scope,
        async () => {
          signal?.throwIfAborted();
          const controller = new AbortController();
          attempt.timedOut = false;
          const onAbort = () => controller.abort(signal?.reason);
          const timer = setTimeout(() => {
            attempt.timedOut = true;
            controller.abort(new Error(`${label} timed out.`));
          }, timeoutMs);
          signal?.addEventListener("abort", onAbort, { once: true });
          const release = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
          };
          attempt.release = release;
          try {
            const res = await fetchFn(url, { ...init, signal: controller.signal });
            if (res.status === 429 || isCloudflareChallenge(res.headers)) {
              try {
                await res.body?.cancel().catch(() => undefined);
              } finally {
                release();
              }
            }
            return res;
          } catch (error) {
            release();
            if (attempt.timedOut) {
              throw new Error(`${label} timed out.`);
            }
            if (signal?.aborted) {
              throw error;
            }
            throw new Error(`${label} (${extractErrorDetail(error, session)}).`);
          }
        },
        signal
      );
    } catch (error) {
      attempt.release();
      throw error;
    }
    try {
      return await consume(response);
    } catch (error) {
      if (attempt.timedOut) {
        throw new Error(`${label} timed out.`);
      }
      throw error;
    } finally {
      attempt.release();
    }
  }

  syncLeagues(): Promise<string[]> {
    this.leagueRequest ??= this.fetchLeagues().finally(() => {
      this.leagueRequest = null;
    });
    return this.leagueRequest;
  }

  private fetchLeagues(): Promise<string[]> {
    return this.scheduleRequest(
      this.rateLimiter,
      "catalog",
      `${TRADE2_ORIGIN}/api/trade2/data/leagues`,
      { headers: this.defaultHeaders() },
      "Trade2 leagues request",
      async (response) => {
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error(`Failed to fetch Trade2 leagues (HTTP ${response.status}).`);
        }
        const json = asRecord(await response.json());
        const leagues: string[] = [];
        for (const raw of asArray(json?.result)) {
          const entry = asRecord(raw);
          if (!entry || typeof entry.id !== "string") continue;
          const realm = typeof entry.realm === "string" ? entry.realm.toLowerCase() : "poe2";
          if (realm === "poe2") leagues.push(entry.id);
        }
        return leagues;
      },
      { timeoutMs: Math.min(this.requestTimeoutMs, 8000) }
    );
  }

  async syncCatalog(): Promise<TradeCatalogSnapshot> {
    const [leagues, statsJson, itemsJson] = await Promise.all([
      this.syncLeagues(),
      this.scheduleRequest(
        this.rateLimiter,
        "catalog",
        `${TRADE2_ORIGIN}/api/trade2/data/stats`,
        { headers: this.defaultHeaders() },
        "Trade2 stats request",
        async (res) => {
          if (!res.ok) {
            await res.body?.cancel().catch(() => undefined);
            throw new Error(`Failed to fetch Trade2 stats (HTTP ${res.status}).`);
          }
          return asRecord(await res.json());
        }
      ),
      this.scheduleRequest(
        this.rateLimiter,
        "catalog",
        `${TRADE2_ORIGIN}/api/trade2/data/items`,
        { headers: this.defaultHeaders() },
        "Trade2 items request",
        async (res) => {
          if (!res.ok) {
            await res.body?.cancel().catch(() => undefined);
            throw new Error(`Failed to fetch Trade2 items (HTTP ${res.status}).`);
          }
          return asRecord(await res.json());
        }
      )
    ]);

    const stats: TradeCatalogStatEntry[] = [];
    for (const rawGroup of asArray(statsJson?.result)) {
      const group = asRecord(rawGroup);
      for (const rawEntry of asArray(group?.entries)) {
        const entry = asRecord(rawEntry);
        if (!entry || typeof entry.id !== "string" || typeof entry.text !== "string") continue;
        stats.push({
          id: entry.id,
          text: entry.text,
          type: typeof entry.type === "string" ? entry.type : String(group?.id ?? "explicit")
        });
      }
    }

    const itemBaseSet = new Set<string>();
    for (const rawGroup of asArray(itemsJson?.result)) {
      const group = asRecord(rawGroup);
      for (const rawEntry of asArray(group?.entries)) {
        const entry = asRecord(rawEntry);
        if (!entry) continue;
        const base =
          typeof entry.type === "string" && entry.type.trim()
            ? entry.type.trim()
            : typeof entry.text === "string"
              ? entry.text.trim()
              : "";
        if (base) itemBaseSet.add(base);
      }
    }

    return {
      fetchedAt: this.clock().toISOString(),
      leagues,
      stats,
      itemBases: [...itemBaseSet].sort((a, b) => a.localeCompare(b))
    };
  }

  async syncEconomyRates(league: string): Promise<EconomyRatesSnapshot> {
    const encodedLeague = encodeURIComponent(league);
    const ratesInExalted: Record<string, number> = { exalted: 1, ex: 1 };
    const itemPricesInExalted: Record<string, number> = {};
    let exaltedPerDivine: number | null = null;
    let currencyLoaded = false;

    for (const category of ECONOMY_CATEGORIES) {
      const url = `${POE_NINJA_ORIGIN}/poe2/api/economy/exchange/current/overview?league=${encodedLeague}&type=${encodeURIComponent(category)}`;
      const payload = await this.scheduleRequest(
        this.economyRateLimiter,
        "economy",
        url,
        { headers: this.defaultHeaders() },
        "poe.ninja economy request",
        async (response) => {
          if (response.status === 404) {
            await response.body?.cancel().catch(() => undefined);
            return null;
          }
          if (!response.ok) {
            await response.body?.cancel().catch(() => undefined);
            if (category === "Currency") {
              throw new Error(`Failed to fetch poe.ninja economy rates (HTTP ${response.status}).`);
            }
            return null;
          }
          return asRecord(await response.json());
        }
      );
      if (!payload) continue;

      const core = asRecord(payload.core);
      const coreRates = asRecord(core?.rates);
      const primaryKey =
        typeof core?.primary === "string" && core.primary.trim()
          ? normalizeCurrencyKey(core.primary)
          : null;

      let exaltedPerPrimary: number | null = null;
      if (primaryKey === "exalted") {
        exaltedPerPrimary = 1;
      } else if (primaryKey && coreRates) {
        for (const [key, value] of Object.entries(coreRates)) {
          if (
            normalizeCurrencyKey(key) === "exalted" &&
            typeof value === "number" &&
            Number.isFinite(value) &&
            value > 0
          ) {
            exaltedPerPrimary = value;
            break;
          }
        }
      }

      if (exaltedPerPrimary === null) {
        continue;
      }

      if (category === "Currency") {
        currencyLoaded = true;
      }

      if (category === "Currency" && coreRates) {
        for (const [key, value] of Object.entries(coreRates)) {
          if (typeof value === "number" && Number.isFinite(value) && value > 0) {
            const norm = normalizeCurrencyKey(key);
            if (norm === "exalted") {
              ratesInExalted.exalted = 1;
              ratesInExalted.ex = 1;
              continue;
            }
            const inExalted = roundNumber(exaltedPerPrimary / value);
            if (inExalted <= 0) continue;
            ratesInExalted[norm] = inExalted;
            if (norm === "divine") {
              ratesInExalted.div = inExalted;
              exaltedPerDivine = inExalted;
            }
          }
        }
      }

      const itemNamesById = new Map<string, string>();
      for (const rawItem of asArray(payload.items)) {
        const entry = asRecord(rawItem);
        if (entry && typeof entry.id === "string" && typeof entry.name === "string") {
          itemNamesById.set(entry.id, entry.name);
        }
      }

      for (const rawLine of asArray(payload.lines)) {
        const line = asRecord(rawLine);
        if (!line) continue;
        const primaryValue =
          typeof line.primaryValue === "number" && Number.isFinite(line.primaryValue) && line.primaryValue > 0
            ? line.primaryValue
            : null;
        if (primaryValue === null) continue;

        const priceInExalted = roundNumber(primaryValue * exaltedPerPrimary);
        if (priceInExalted <= 0) continue;

        const id = typeof line.id === "string" ? line.id : "";
        const displayName =
          itemNamesById.get(id) ?? (typeof line.currencyTypeName === "string" ? line.currencyTypeName : id);
        if (displayName) {
          itemPricesInExalted[displayName] = priceInExalted;
        }
        if (category === "Currency" && id) {
          const norm = normalizeCurrencyKey(id);
          if (norm === "exalted") continue;
          ratesInExalted[norm] = priceInExalted;
          if (norm === "divine") {
            ratesInExalted.div = priceInExalted;
            exaltedPerDivine = priceInExalted;
          }
        }
      }
    }

    if (!currencyLoaded) {
      throw new Error(`poe.ninja returned no currency feed for league "${league}".`);
    }

    return {
      league,
      fetchedAt: this.clock().toISOString(),
      exaltedPerDivine,
      ratesInExalted,
      itemPricesInExalted
    };
  }

  private requestSearch(league: string, payload: TradeSearchQueryPayload, signal?: AbortSignal) {
    const searchUrl = `${TRADE2_ORIGIN}/api/trade2/search/poe2/${encodeURIComponent(league)}`;
    const browserSession = this.useBrowserSession();
    const { headers, redirect, session } = browserSession
      ? {
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          redirect: "error" as RequestRedirect,
          session: null
        }
      : {
          ...this.sessionInit(),
          headers: { ...this.sessionInit().headers, "Content-Type": "application/json" }
        };
    return this.scheduleRequest(
      this.rateLimiter,
      "search",
      searchUrl,
      {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        ...(browserSession ? { credentials: "include" as RequestCredentials } : {}),
        ...(redirect ? { redirect } : {})
      },
      "Trade2 search failed",
      async (response) => {
        if (!response.ok) {
          if (browserSession && (response.status === 401 || response.status === 403)) {
            await response.body?.cancel().catch(() => undefined);
            throw new TradeAuthError(
              response.status,
              `Trade2 rejected your session (HTTP ${response.status}). Sign in again via Verify Trade2 Session.`
            );
          }
          if (session && (response.status === 401 || response.status === 403)) {
            await response.body?.cancel().catch(() => undefined);
            throw new TradeAuthError(
              response.status,
              `Trade2 rejected your session (HTTP ${response.status}). Update POESESSID in Setup Wizard.`
            );
          }
          const detail = await readTradeErrorDetail(response, session);
          throw new Error(`Trade2 search failed (HTTP ${response.status}${detail ? `: ${detail}` : ""}).`);
        }
        return asRecord(await response.json());
      },
      { signal, session, fetchFn: browserSession ? this.sessionFetchFn : this.fetchFn }
    );
  }

  async createLiveSearch(league: string, payload: TradeSearchQueryPayload, signal: AbortSignal): Promise<string> {
    const result = await this.requestSearch(league, payload, signal);
    if (typeof result?.id !== "string" || !result.id) throw new Error("Trade2 returned no Live Search ID.");
    return result.id;
  }

  async fetchListings(
    league: string, searchId: string | null, ids: string[], rates: EconomyRatesSnapshot | null,
    signal?: AbortSignal
  ): Promise<{ offers: TradeListingOffer[]; warnings: string[] }> {
    const offers: TradeListingOffer[] = [];
    const warnings: string[] = [];

    for (let i = 0; i < ids.length; i += FETCH_BATCH_SIZE) {
      const batch = ids.slice(i, i + FETCH_BATCH_SIZE);
      const querySuffix = searchId ? `?query=${encodeURIComponent(searchId)}&realm=poe2` : "?realm=poe2";
      const fetchUrl = `${TRADE2_ORIGIN}/api/trade2/fetch/${batch.map(encodeURIComponent).join(",")}${querySuffix}`;
      const browserSession = this.useBrowserSession();
      const { headers, redirect, session } = browserSession
        ? {
            headers: { Accept: "application/json" },
            redirect: "error" as RequestRedirect,
            session: null
          }
        : this.sessionInit();

      const batchResult = await this.scheduleRequest(
        this.rateLimiter,
        "fetch",
        fetchUrl,
        {
          headers,
          ...(browserSession ? { credentials: "include" as RequestCredentials } : {}),
          ...(redirect ? { redirect } : {})
        },
        "Trade2 fetch failed",
        async (fetchRes) => {
          if (!fetchRes.ok) {
            if (browserSession && (fetchRes.status === 401 || fetchRes.status === 403)) {
              await fetchRes.body?.cancel().catch(() => undefined);
              throw new TradeAuthError(
                fetchRes.status,
                `Trade2 rejected your session (HTTP ${fetchRes.status}). Sign in again via Verify Trade2 Session.`
              );
            }
            if (session && (fetchRes.status === 401 || fetchRes.status === 403)) {
              await fetchRes.body?.cancel().catch(() => undefined);
              throw new TradeAuthError(
                fetchRes.status,
                `Trade2 rejected your session (HTTP ${fetchRes.status}). Update POESESSID in Setup Wizard.`
              );
            }
            const detail = await readTradeErrorDetail(fetchRes, session);
            return {
              warning: `Fetch batch failed (HTTP ${fetchRes.status}${detail ? `: ${detail}` : ""}).`,
              json: null
            };
          }
          return { warning: null, json: asRecord(await fetchRes.json()) };
        },
        { signal, session, fetchFn: browserSession ? this.sessionFetchFn : this.fetchFn }
      );

      if (batchResult.warning) {
        warnings.push(batchResult.warning);
        continue;
      }

      for (const rawEntry of asArray(batchResult.json?.result)) {
        const parsed = parseRawOffer(rawEntry, league, searchId, rates);
        if (parsed) offers.push(parsed);
      }
    }

    return { offers, warnings };
  }

  async searchSlot(
    league: string,
    payload: TradeSearchQueryPayload,
    rates: EconomyRatesSnapshot | null
  ): Promise<RawSlotSearchResponse> {
    const searchJson = await this.requestSearch(league, payload);
    const searchId = typeof searchJson?.id === "string" ? searchJson.id : null;
    const resultIds = asArray(searchJson?.result)
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      .slice(0, MAX_FETCH_IDS);

    const tradeUrl = buildTradeUrl(league, searchId);
    const { offers, warnings } = await this.fetchListings(league, searchId, resultIds, rates);
    return { searchId, tradeUrl, fetchedAt: this.clock().toISOString(), offers, warnings };
  }
}
