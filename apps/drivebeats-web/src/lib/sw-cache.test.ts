// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  IMMUTABLE_ASSET_CACHE_NAME,
  loadWorker,
  SHELL_CACHE_NAME,
} from "./sw-test-runtime";

const previous = "drivebeats-shell-v5";
const media = "drivebeats-media-v1";
const offline = async () => {
  throw new Error("offline");
};
function request(path: string, destination: RequestDestination = "script") {
  const request = new Request(new URL(path, "https://drivebeats.test"));
  Object.defineProperty(request, "destination", { value: destination });
  if (destination === "document")
    Object.defineProperty(request, "mode", { value: "navigate" });
  return request;
}

describe("service worker cache generations", () => {
  it("stages a separate shell, then promotes it without losing shared chunks or audio", async () => {
    const worker = loadWorker({ fetchImpl: offline });
    const old = await worker.caches.open(previous);
    await old.put("/app", new Response("old app"));
    const assets = await worker.caches.open(IMMUTABLE_ASSET_CACHE_NAME);
    await assets.put("/_next/static/main.js", new Response("chunk"));
    const audio = await worker.caches.open(media);
    await audio.put("/cached-media/1", new Response("audio"));
    await worker.caches.open("drivebeats-assets-v0");
    await worker.caches.open("another-app");
    await worker.dispatchLifecycle("install");
    expect(await (await old.match("/app"))?.text()).toBe("old app");
    expect(await worker.caches.keys()).toContain(previous);
    const staged = await worker.caches.open(SHELL_CACHE_NAME);
    expect([...staged.entries.keys()]).toEqual(
      expect.arrayContaining([
        "/",
        "/app",
        "/manifest.webmanifest",
        "/web-app-manifest-192x192.png",
        "/web-app-manifest-512x512.png",
      ]),
    );
    await worker.dispatchLifecycle("activate");
    expect((await worker.caches.keys()).sort()).toEqual(
      [
        SHELL_CACHE_NAME,
        IMMUTABLE_ASSET_CACHE_NAME,
        media,
        "another-app",
      ].sort(),
    );
    for (const [path, destination, expected] of [
      ["/", "document", "/app"],
      ["/_next/static/main.js", "script", "chunk"],
      ["/cached-media/1", "audio", "audio"],
    ] as const) {
      const event = worker.dispatchFetch(request(path, destination));
      expect(await (await event.response).text()).toBe(expected);
      await Promise.all(event.lifetimePromises);
    }
  });

  it("rejects incomplete installation and never serves a different generation offline", async () => {
    const worker = loadWorker({ fetchImpl: offline });
    const old = await worker.caches.open(previous);
    await old.put("/app", new Response("old app"));
    const staged = await worker.caches.open(SHELL_CACHE_NAME);
    vi.spyOn(staged, "addAll").mockRejectedValueOnce(
      new Error("network error"),
    );
    await expect(worker.dispatchLifecycle("install")).rejects.toThrow(
      "network error",
    );
    expect(await (await old.match("/app"))?.text()).toBe("old app");
    for (const req of [
      request("/app", "document"),
      request("/_next/static/missing.js"),
    ]) {
      const event = worker.dispatchFetch(req);
      expect((await event.response).status).toBe(503);
      await Promise.all(event.lifetimePromises);
    }
  });

  it.each([
    ["/_next/static/chunks/a.js", "script", true],
    ["/_next/static/css/main.css", "style", true],
    ["/_next/static/media/font.woff2", "font", true],
    ["/not/_next/static/a.js", "script", false],
    ["/theme-init.js", "script", false],
    ["/icon.png", "image", false],
  ] as const)(
    "stores %s in just the appropriate cache",
    async (path, destination, immutable) => {
      const worker = loadWorker();
      const event = worker.dispatchFetch(request(path, destination));
      await Promise.all(event.lifetimePromises);
      expect(await worker.caches.keys()).toEqual([
        immutable ? IMMUTABLE_ASSET_CACHE_NAME : SHELL_CACHE_NAME,
      ]);
    },
  );

  it.each([
    [400, 400],
    [405, 300],
  ])(
    "keeps the newest chunks on activation with %i assets",
    async (count, retained) => {
      const worker = loadWorker();
      const cache = await worker.caches.open(IMMUTABLE_ASSET_CACHE_NAME);
      const paths = Array.from(
        { length: count },
        (_, index) => `/_next/static/${index}.js`,
      );
      for (const path of paths) cache.entries.set(path, new Response());
      await worker.dispatchLifecycle("activate");
      expect([...cache.entries.keys()]).toEqual(paths.slice(-retained));
    },
  );

  it("clears every DriveBeats generation and preserves other apps on the origin", async () => {
    const worker = loadWorker();
    for (const name of [
      previous,
      SHELL_CACHE_NAME,
      IMMUTABLE_ASSET_CACHE_NAME,
      media,
      "other",
    ])
      await worker.caches.open(name);
    await worker.dispatchLifecycle("message", "CLEAR_CACHES");
    await worker.dispatchLifecycle("message", "CLEAR_CACHES");
    expect(await worker.caches.keys()).toEqual(["other"]);
  });
});
