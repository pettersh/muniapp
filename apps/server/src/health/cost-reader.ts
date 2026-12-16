import { DefaultAzureCredential } from "@azure/identity";
import type { CostReading } from "@muni/shared";
import type { Logger } from "../logger.js";

/**
 * Reads the month's cost and forecast from the installation's own budget (feature 8 research R10),
 * with the app's managed identity. At start and every 6 hours, never on the request path: a page
 * reads the cached figure. A failed read keeps the last good one. Logs hold the status only.
 */
export interface CostReaderDeps {
  /** The budget's resource ID, or null: then nothing is read and the cost is `not_configured`. */
  budgetId: string | null;
  logger: Logger;
  clientId?: string;
  /** Returns a token for `https://management.azure.com/.default`. Tests inject one. */
  getToken?: () => Promise<string>;
  fetch?: typeof fetch;
  now?: () => number;
}

export const costReadIntervalMs = 6 * 60 * 60 * 1000;

interface BudgetAnswer {
  properties?: {
    amount?: number;
    currentSpend?: { amount?: number; unit?: string };
    forecastSpend?: { amount?: number };
  };
}

export class CostReader {
  private reading: CostReading;
  private timer: NodeJS.Timeout | undefined;
  private readonly now: () => number;
  private readonly fetcher: typeof fetch;
  private readonly getToken: () => Promise<string>;

  constructor(private readonly deps: CostReaderDeps) {
    this.now = deps.now ?? Date.now;
    this.fetcher = deps.fetch ?? fetch;
    this.reading = deps.budgetId
      ? { state: "unavailable", readAt: null }
      : { state: "not_configured" };
    this.getToken =
      deps.getToken ??
      (() => {
        const credential = new DefaultAzureCredential({ managedIdentityClientId: deps.clientId });
        return credential
          .getToken("https://management.azure.com/.default")
          .then((token) => token.token);
      });
  }

  /** The last reading. */
  current(): CostReading {
    return this.reading;
  }

  /** Reads now, then every 6 hours. Does nothing without a budget. */
  start(): void {
    if (!this.deps.budgetId || this.timer) return;
    void this.read();
    this.timer = setInterval(() => void this.read(), costReadIntervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async read(): Promise<void> {
    const { budgetId, logger } = this.deps;
    if (!budgetId) return;
    try {
      const token = await this.getToken();
      const res = await this.fetcher(
        `https://management.azure.com${budgetId}?api-version=2023-11-01`,
        { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) },
      );
      if (!res.ok) {
        logger.warn({ status: res.status }, "cost read failed");
        return;
      }
      const mapped = mapBudget((await res.json()) as BudgetAnswer, this.now());
      if (!mapped) {
        logger.warn({ status: res.status }, "cost read failed");
        return;
      }
      this.reading = mapped;
    } catch {
      // The error can carry the resource ID, so only the fact is logged.
      logger.warn({ status: 0 }, "cost read failed");
    }
  }
}

function mapBudget(answer: BudgetAnswer, readAt: number): CostReading | null {
  const p = answer.properties;
  const spent = p?.currentSpend?.amount;
  const unit = p?.currentSpend?.unit;
  if (typeof p?.amount !== "number" || typeof spent !== "number" || !unit) return null;
  const forecast = p.forecastSpend?.amount;
  return {
    state: "ok",
    spent: Math.max(0, spent),
    forecast: typeof forecast === "number" ? Math.max(0, forecast) : null,
    budget: Math.max(0, p.amount),
    currency: unit,
    readAt,
  };
}
