import { describe, expect, it, vi } from "vitest";
import { CostReader } from "../../../src/health/cost-reader.js";

// The cost reading (feature 8 US6, data-model.md Cost reading.spent, .forecast, .budget,
// .currency, .readAt and .state).

const budgetId =
  "/subscriptions/00000000-0000-4000-8000-000000000000/resourceGroups/rg-muni/providers/Microsoft.Consumption/budgets/budget-muni-prod";

const answer = (properties: object, status = 200) =>
  new Response(JSON.stringify({ properties }), { status });

function setup(responses: Array<Response | Error>, id: string | null = budgetId) {
  const warn = vi.fn();
  const logger = { warn } as never;
  const fetchMock = vi.fn(async () => {
    const next = responses.shift()!;
    if (next instanceof Error) throw next;
    return next;
  });
  let clock = 1000;
  const reader = new CostReader({
    budgetId: id,
    logger,
    getToken: async () => "token",
    fetch: fetchMock as never,
    now: () => clock,
  });
  return { reader, warn, fetchMock, tick: (t: number) => (clock = t) };
}

describe("CostReader", () => {
  it("is not_configured, and makes no call, without a budget", async () => {
    const { reader, fetchMock } = setup([], null);
    await reader.read();
    reader.start();
    expect(reader.current()).toEqual({ state: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is unavailable before anything was read", () => {
    expect(setup([]).reader.current()).toEqual({ state: "unavailable", readAt: null });
  });

  it("maps spent, forecast, budget, currency and readAt", async () => {
    const { reader, fetchMock } = setup([
      answer({
        amount: 100,
        currentSpend: { amount: 41.5, unit: "NOK" },
        forecastSpend: { amount: 78 },
      }),
    ]);
    await reader.read();
    expect(reader.current()).toEqual({
      state: "ok",
      spent: 41.5,
      forecast: 78,
      budget: 100,
      currency: "NOK",
      readAt: 1000,
    });
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0]![0]).toBe(`https://management.azure.com${budgetId}?api-version=2023-11-01`);
  });

  it("gives a null forecast when Azure gives none", async () => {
    const { reader } = setup([answer({ amount: 100, currentSpend: { amount: 1, unit: "EUR" } })]);
    await reader.read();
    expect(reader.current()).toMatchObject({ state: "ok", forecast: null });
  });

  it("keeps the last good reading, with its readAt, after a failure, and logs the status only", async () => {
    const { reader, warn, tick } = setup([
      answer({ amount: 100, currentSpend: { amount: 5, unit: "NOK" } }),
      answer({}, 403),
      new Error(`boom ${budgetId}`),
      answer({ nonsense: true }),
    ]);
    await reader.read();
    tick(9000);
    await reader.read();
    await reader.read();
    await reader.read();
    expect(reader.current()).toMatchObject({ state: "ok", spent: 5, readAt: 1000 });
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      { status: 403 },
      { status: 0 },
      { status: 200 },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("subscriptions");
  });

  it("stays unavailable when the first read fails", async () => {
    const { reader } = setup([answer({}, 500)]);
    await reader.read();
    expect(reader.current()).toEqual({ state: "unavailable", readAt: null });
  });
});
