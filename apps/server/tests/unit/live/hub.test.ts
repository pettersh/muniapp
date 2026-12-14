import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveLookup } from "../../../src/access/membership.js";
import { combineMs, LiveHub, type LiveStream } from "../../../src/live/hub.js";
import { addList, addMember, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

class FakeStream implements LiveStream {
  events: { event: string; version: number }[] = [];
  closed = false;
  send(event: string, data: { version: number }) {
    this.events.push({ event, version: data.version });
  }
  close() {
    this.closed = true;
  }
}

function setup() {
  const { db } = temporaryDatabase();
  const [owner, editor, stranger, admin, removed] = [
    addUser(db),
    addUser(db),
    addUser(db),
    addUser(db),
    addUser(db),
  ];
  const listId = addList(db, { owner });
  addMember(db, { listId, userId: editor, role: "editor" });
  addMember(db, { listId, userId: removed, role: "editor", deletedAt: 5 });
  const hub = new LiveHub(liveLookup(db));
  const streams = {
    owner: new FakeStream(),
    editor: new FakeStream(),
    stranger: new FakeStream(),
    admin: new FakeStream(),
    removed: new FakeStream(),
  };
  hub.add({ userId: owner, isAdmin: false }, streams.owner);
  hub.add({ userId: editor, isAdmin: false }, streams.editor);
  hub.add({ userId: stranger, isAdmin: false }, streams.stranger);
  hub.add({ userId: admin, isAdmin: true }, streams.admin);
  hub.add({ userId: removed, isAdmin: false }, streams.removed);
  return { db, hub, streams, listId, owner, editor };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("LiveHub (contracts/live-updates.md)", () => {
  it("sends only to members of a list that changed", () => {
    const { hub, streams, listId } = setup();
    hub.notify({ version: 7, listIds: [listId] });
    vi.advanceTimersByTime(combineMs);
    expect(streams.owner.events).toEqual([{ event: "changed", version: 7 }]);
    expect(streams.editor.events).toEqual([{ event: "changed", version: 7 }]);
    expect(streams.stranger.events).toEqual([]);
    expect(streams.admin.events).toEqual([]);
    expect(streams.removed.events).toEqual([]);
  });

  it("reaches the members of a deleted list", () => {
    const { db, hub, streams, owner } = setup();
    const deleted = addList(db, { owner, deletedAt: 9 });
    hub.notify({ version: 8, listIds: [deleted] });
    vi.advanceTimersByTime(combineMs);
    expect(streams.owner.events).toEqual([{ event: "changed", version: 8 }]);
    expect(streams.editor.events).toEqual([]);
  });

  it("combines events within 50 ms, keeping the highest version", () => {
    const { hub, streams, listId } = setup();
    for (const version of [12, 15, 11, 19, 13, 14, 18, 16, 10, 17]) {
      hub.notify({ version, listIds: [listId] });
    }
    vi.advanceTimersByTime(combineMs - 1);
    expect(streams.owner.events).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(streams.owner.events).toEqual([{ event: "changed", version: 19 }]);
  });

  it("closes a user's streams without an event, and all streams", () => {
    const { hub, streams, listId, editor } = setup();
    expect(hub.count()).toBe(5);
    hub.notify({ version: 3, listIds: [listId] });
    hub.closeUser(editor);
    vi.advanceTimersByTime(combineMs);
    expect(streams.editor).toMatchObject({ closed: true, events: [] });
    expect(hub.count()).toBe(4);
    hub.closeAll();
    expect(hub.count()).toBe(0);
    expect(streams.owner.closed).toBe(true);
  });

  it("stops sending to a stream that was removed", () => {
    const { hub, listId } = setup();
    const extra = new FakeStream();
    const remove = hub.add({ userId: "nobody", isAdmin: false }, extra);
    remove();
    hub.notify({ version: 1, listIds: [listId] });
    vi.advanceTimersByTime(combineMs);
    expect(extra.events).toEqual([]);
  });

  describe("notifyUser (feature 5 contracts/access-layer.md)", () => {
    it("sends only to the user's own streams, one event each", () => {
      const { hub, streams, owner } = setup();
      const second = new FakeStream();
      hub.add({ userId: owner, isAdmin: false }, second);
      hub.notifyUser(owner, 4);
      vi.advanceTimersByTime(combineMs);
      expect(streams.owner.events).toEqual([{ event: "changed", version: 4 }]);
      expect(second.events).toEqual([{ event: "changed", version: 4 }]);
      expect(streams.editor.events).toEqual([]);
      expect(streams.stranger.events).toEqual([]);
      expect(streams.admin.events).toEqual([]);
      expect(streams.removed.events).toEqual([]);
    });

    it("combines with notify within 50 ms into one event with the highest version", () => {
      const { hub, streams, owner, listId } = setup();
      hub.notify({ version: 6, listIds: [listId] });
      hub.notifyUser(owner, 9);
      hub.notify({ version: 7, listIds: [listId] });
      vi.advanceTimersByTime(combineMs);
      expect(streams.owner.events).toEqual([{ event: "changed", version: 9 }]);
      expect(streams.editor.events).toEqual([{ event: "changed", version: 7 }]);
    });
  });
});
