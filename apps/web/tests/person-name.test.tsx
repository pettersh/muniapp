import { render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { describe, expect, it } from "vitest";
import { PersonName } from "../src/components/person-name";
import { createI18n } from "../src/i18n";
import { db } from "../src/store/db";
import "./support";

const ola = { id: "33333333-3333-4333-8333-333333333333", name: "Ola Nordmann", deleted: false };
const gone = { id: "44444444-4444-4444-8444-444444444444", name: "", deleted: true };

async function show(id: string, languages = ["en"]) {
  const i18n = await createI18n(languages);
  return render(
    <I18nextProvider i18n={i18n}>
      <p data-testid="name">
        <PersonName id={id} withInitials />
      </p>
    </I18nextProvider>,
  );
}

describe("PersonName (feature 4 rule 9, FR-049)", () => {
  it("shows the name with initials hidden from the screen reader", async () => {
    await db.people.bulkPut([ola, gone]);
    await show(ola.id);
    expect(await screen.findByText("Ola Nordmann")).toBeTruthy();
    const initials = screen.getByText("ON");
    expect(initials.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows 'Deleted user' in the user's language", async () => {
    await db.people.bulkPut([ola, gone]);
    await show(gone.id, ["nb"]);
    expect(await screen.findByText("Slettet bruker")).toBeTruthy();
  });

  it("shows nothing for a person the device does not know", async () => {
    await show("55555555-5555-4555-8555-555555555555");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId("name").textContent).toBe("");
  });
});
