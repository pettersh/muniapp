import { pushPayload } from "@muni/shared";
import { describe, expect, it } from "vitest";
import {
  listDeletedPayload,
  listRemovedPayload,
  payloadLanguage,
  reminderPayload,
} from "../../../src/push/payload.js";

const task = { id: "t1", title: "Call the dentist", listId: "l1" };
const list = { id: "l1", name: "Holiday packing" };

describe("the notifications' content (feature 6 contracts/push-api.md Payload)", () => {
  it("shows a reminder's title and list name, and opens the task", () => {
    for (const lang of ["nb", "en"] as const) {
      expect(reminderPayload(task, "Home", lang)).toEqual({
        kind: "reminder",
        title: "Call the dentist",
        body: "Home",
        tag: "reminder:t1",
        url: "/lists/l1/tasks/t1",
        lang,
      });
    }
  });

  it("tells a removed member in their language, and opens the home page", () => {
    expect(listRemovedPayload(list, "en")).toEqual({
      kind: "listRemoved",
      title: "Muni",
      body: "You no longer have access to “Holiday packing”",
      tag: "list:l1",
      url: "/",
      lang: "en",
    });
    expect(listRemovedPayload(list, "nb").body).toBe(
      "Du har ikke lenger tilgang til «Holiday packing»",
    );
  });

  it("tells the members of a deleted list in their language", () => {
    expect(listDeletedPayload(list, "en")).toMatchObject({
      kind: "listDeleted",
      body: "“Holiday packing” was deleted by its owner",
      tag: "list:l1",
      url: "/",
    });
    expect(listDeletedPayload(list, "nb").body).toBe("«Holiday packing» ble slettet av eieren");
  });

  it("gives payloads that the shared schema accepts", () => {
    for (const payload of [
      reminderPayload(task, "Home", "nb"),
      listRemovedPayload(list, "en"),
      listDeletedPayload(list, "nb"),
    ]) {
      expect(pushPayload.parse(payload)).toEqual(payload);
    }
  });

  it("uses the user's chosen language, else the device's (FR-036)", () => {
    expect(payloadLanguage("en", "nb")).toBe("en");
    expect(payloadLanguage("nb", "en")).toBe("nb");
    expect(payloadLanguage(null, "nb")).toBe("nb");
    expect(payloadLanguage(undefined, "en")).toBe("en");
    expect(payloadLanguage("de", "en")).toBe("en");
  });
});
