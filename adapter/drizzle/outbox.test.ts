import { describe, expect, it } from "bun:test";
import { parseEventsUri, toSubscriber } from "./outbox.ts";

describe("parseEventsUri", () => {
  it.each([
    ['{"events_uri":"https://soko.example/api/id/events"}'],
    [JSON.stringify('{"events_uri":"https://soko.example/api/id/events"}')],
  ])("JSON（何重でも）から events_uri を取り出す: %s", (raw) => {
    expect(parseEventsUri(raw)).toBe("https://soko.example/api/id/events");
  });

  it.each([[null], ["not json"], ['{"other":1}'], ['{"events_uri":1}']])(
    "取り出せなければ null: %p",
    (raw) => {
      expect(parseEventsUri(raw)).toBeNull();
    },
  );
});

describe("toSubscriber", () => {
  it("正しい行は Subscriber にする", () => {
    expect(
      toSubscriber({
        clientId: "soko",
        metadata: '{"events_uri":"https://soko.example/api/id/events"}',
      }),
    ).toEqual({
      type: "Subscriber",
      clientId: "soko",
      endpoint: "https://soko.example/api/id/events",
    } as never);
  });

  it.each([
    ['{"events_uri":"http://soko.example/api/id/events"}'],
    ['{"events_uri":"javascript:alert(1)"}'],
    [null],
  ])("events_uri が正しくなければ捨てる: %p", (metadata) => {
    expect(toSubscriber({ clientId: "soko", metadata })).toBeNull();
  });
});
