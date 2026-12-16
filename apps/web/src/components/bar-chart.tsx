import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

export interface BarRow {
  key: string;
  label: string;
  value: number;
  /** Replaces the number as the row's text, such as "8 of 12". */
  text?: string;
}

/**
 * A figure with a list of label and number, and a decorative bar sized as a share of the largest
 * value (feature 7 research R13, contracts/screens.md "Figures"). The numbers are the text a
 * screen reader reads, so the bars are hidden from it and color never carries a meaning. With
 * `columns` the bars stand up, as in a chart of days.
 */
export function BarChart({
  caption,
  rows,
  columns = false,
}: {
  caption: ReactNode;
  rows: BarRow[];
  columns?: boolean;
}) {
  const { i18n } = useTranslation();
  const captionId = useId();
  const format = new Intl.NumberFormat(i18n.language);
  const largest = Math.max(0, ...rows.map((row) => row.value));
  return (
    <figure className={columns ? "chart chart-columns" : "chart"} aria-labelledby={captionId}>
      <figcaption id={captionId} className="chart-caption">
        {caption}
      </figcaption>
      <ul className="chart-rows">
        {rows.map((row) => (
          <li key={row.key} className="chart-row">
            <span className="chart-label">{row.label}</span>
            <span className="chart-value">{row.text ?? format.format(row.value)}</span>
            <div className="chart-track" aria-hidden="true">
              <div
                className="chart-bar"
                style={
                  { "--share": largest === 0 ? 0 : row.value / largest } as React.CSSProperties
                }
              />
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}
