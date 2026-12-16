import { render, screen, within } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { describe, expect, it } from "vitest";
import { BarChart } from "../src/components/bar-chart";
import { createI18n } from "../src/i18n";

async function renderChart(ui: React.ReactElement, languages = ["en"]) {
  const i18n = await createI18n(languages);
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

describe("BarChart (feature 7 research R13)", () => {
  it("is a figure with a caption and a list of label and number", async () => {
    await renderChart(
      <BarChart
        caption="Devices"
        rows={[
          { key: "a", label: "Android", value: 3 },
          { key: "b", label: "Desktop", value: 1 },
        ]}
      />,
    );
    const figure = screen.getByRole("figure", { name: "Devices" });
    const rows = within(figure).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["Android3", "Desktop1"]);
  });

  it("hides the bars from a screen reader and sizes them as a share of the largest value", async () => {
    const { container } = await renderChart(
      <BarChart
        caption="Chart"
        rows={[
          { key: "a", label: "A", value: 4 },
          { key: "b", label: "B", value: 1 },
        ]}
      />,
    );
    const tracks = container.querySelectorAll(".chart-track");
    expect([...tracks].every((track) => track.getAttribute("aria-hidden") === "true")).toBe(true);
    const shares = [...container.querySelectorAll<HTMLElement>(".chart-bar")].map((bar) =>
      bar.style.getPropertyValue("--share"),
    );
    expect(shares).toEqual(["1", "0.25"]);
  });

  it("shows zeros as empty tracks with 0", async () => {
    const { container } = await renderChart(
      <BarChart
        caption="Chart"
        rows={[
          { key: "a", label: "A", value: 0 },
          { key: "b", label: "B", value: 0 },
        ]}
      />,
    );
    expect(screen.getAllByText("0")).toHaveLength(2);
    const shares = [...container.querySelectorAll<HTMLElement>(".chart-bar")].map((bar) =>
      bar.style.getPropertyValue("--share"),
    );
    expect(shares).toEqual(["0", "0"]);
  });

  it("formats numbers for the language, and lets a row carry its own text", async () => {
    await renderChart(
      <BarChart
        caption="Chart"
        rows={[
          { key: "a", label: "A", value: 12345 },
          { key: "b", label: "B", value: 8, text: "8 of 12" },
        ]}
      />,
      ["nb"],
    );
    expect(screen.getByText(/^12\s345$/)).toBeTruthy();
    expect(screen.getByText("8 of 12")).toBeTruthy();
  });
});
