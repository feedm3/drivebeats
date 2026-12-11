// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deferred,
  IMMUTABLE_ASSET_CACHE_NAME,
  IndexedDbReadController,
  loadWorker,
  OFFLINE_MEDIA_TIMEOUT_MS,
  RuntimeCacheStorage,
  SHELL_CACHE_NAME,
} from "./sw-test-runtime";

function observeSettlement(promise: Promise<unknown>) {
  let settled = false;
  void promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  return () => settled;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("actual service-worker fetch lifetime", () => {
  it("retains a navigation cache write until it completes", async () => {
    const caches = new RuntimeCacheStorage();
    const put = deferred();
    const shellCache = await caches.open(SHELL_CACHE_NAME);
    shellCache.putBarrier = put.promise;
    const worker = loadWorker({
      caches,
      fetchImpl: async () =>
        new Response("fresh app", {
          headers: { "Content-Type": "text/html" },
        }),
    });

    const request = new Request("https://drivebeats.test/app");
    Object.defineProperty(request, "mode", { value: "navigate" });
    const fetchEvent = worker.dispatchFetch(request);
    const response = await fetchEvent.response;

    expect(await response.text()).toBe("fresh app");
    expect(fetchEvent.lifetimePromises).toHaveLength(1);
    const lifetime = Promise.all(fetchEvent.lifetimePromises);
    const isLifetimeSettled = observeSettlement(lifetime);
    await Promise.resolve();
    expect(isLifetimeSettled()).toBe(false);

    put.resolve();
    await lifetime;
    expect(await (await shellCache.match("/app"))?.text()).toBe("fresh app");
  });

  it("retains mutable static revalidation after returning a cached response", async () => {
    const caches = new RuntimeCacheStorage();
    const shellCache = await caches.open(SHELL_CACHE_NAME);
    await shellCache.put(
      "/theme-init.js",
      new Response("old theme", {
        headers: { "Content-Type": "text/javascript" },
      }),
    );
    const put = deferred();
    shellCache.putBarrier = put.promise;
    const worker = loadWorker({
      caches,
      fetchImpl: async () =>
        new Response("new theme", {
          headers: { "Content-Type": "text/javascript" },
        }),
    });

    const request = new Request("https://drivebeats.test/theme-init.js");
    Object.defineProperty(request, "destination", { value: "script" });
    const fetchEvent = worker.dispatchFetch(request);

    expect(await (await fetchEvent.response).text()).toBe("old theme");
    expect(fetchEvent.lifetimePromises).toHaveLength(1);
    const lifetime = Promise.all(fetchEvent.lifetimePromises);
    const isLifetimeSettled = observeSettlement(lifetime);
    await Promise.resolve();
    expect(isLifetimeSettled()).toBe(false);

    put.resolve();
    await lifetime;
    expect(await (await shellCache.match("/theme-init.js"))?.text()).toBe(
      "new theme",
    );
  });

  it("retains an immutable asset cache write without changing cache-first behavior", async () => {
    const caches = new RuntimeCacheStorage();
    const assetCache = await caches.open(IMMUTABLE_ASSET_CACHE_NAME);
    const put = deferred();
    assetCache.putBarrier = put.promise;
    const fetchImpl = vi.fn(
      async () =>
        new Response("new chunk", {
          headers: { "Content-Type": "text/javascript" },
        }),
    );
    const worker = loadWorker({ caches, fetchImpl });
    const request = new Request(
      "https://drivebeats.test/_next/static/chunks/app-123.js",
    );
    Object.defineProperty(request, "destination", { value: "script" });

    const fetchEvent = worker.dispatchFetch(request);
    expect(await (await fetchEvent.response).text()).toBe("new chunk");
    expect(fetchEvent.lifetimePromises).toHaveLength(1);
    const lifetime = Promise.all(fetchEvent.lifetimePromises);
    const isLifetimeSettled = observeSettlement(lifetime);
    await Promise.resolve();
    expect(isLifetimeSettled()).toBe(false);

    put.resolve();
    await lifetime;
    expect(
      await (await assetCache.match("/_next/static/chunks/app-123.js"))?.text(),
    ).toBe("new chunk");

    const cachedFetch = worker.dispatchFetch(request);
    expect(await (await cachedFetch.response).text()).toBe("new chunk");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("actual service-worker offline media", () => {
  it("creates the complete shared version-1 schema when the worker opens it first", async () => {
    const controller = new IndexedDbReadController();
    const worker = loadWorker({ indexedDB: controller.indexedDb });

    const fetchEvent = worker.dispatchFetch(
      new Request("https://drivebeats.test/offline-media/missing-track"),
    );
    controller.upgrade();
    controller.completeOpen();
    await Promise.resolve();
    controller.succeedRead(undefined);
    controller.completeTransaction();

    expect((await fetchEvent.response).status).toBe(404);
    expect([...controller.stores].sort()).toEqual([
      "offline_collections",
      "offline_tracks",
    ]);
  });

  it("returns 503 when opening IndexedDB never settles", async () => {
    vi.useFakeTimers();
    const controller = new IndexedDbReadController();
    const worker = loadWorker({ indexedDB: controller.indexedDb });

    const fetchEvent = worker.dispatchFetch(
      new Request("https://drivebeats.test/offline-media/track-1"),
    );
    const isResponseSettled = observeSettlement(fetchEvent.response);
    await vi.advanceTimersByTimeAsync(OFFLINE_MEDIA_TIMEOUT_MS);
    expect(isResponseSettled()).toBe(true);

    const response = await fetchEvent.response;
    expect(response.status).toBe(503);
    expect(response.statusText).toBe("Offline Storage Unavailable");
  });

  it("closes a database that opens after its deadline", async () => {
    vi.useFakeTimers();
    const controller = new IndexedDbReadController();
    const worker = loadWorker({ indexedDB: controller.indexedDb });

    const fetchEvent = worker.dispatchFetch(
      new Request("https://drivebeats.test/offline-media/track-1"),
    );
    await vi.advanceTimersByTimeAsync(OFFLINE_MEDIA_TIMEOUT_MS);
    const isResponseSettled = observeSettlement(fetchEvent.response);
    await Promise.resolve();
    expect(isResponseSettled()).toBe(true);

    expect((await fetchEvent.response).status).toBe(503);

    controller.completeOpen();
    expect(controller.close).toHaveBeenCalledOnce();
  });

  it("returns 503 when an IndexedDB read never settles", async () => {
    vi.useFakeTimers();
    const controller = new IndexedDbReadController();
    const worker = loadWorker({ indexedDB: controller.indexedDb });

    const fetchEvent = worker.dispatchFetch(
      new Request("https://drivebeats.test/offline-media/track-1"),
    );
    controller.completeOpen();
    await Promise.resolve();
    const isResponseSettled = observeSettlement(fetchEvent.response);
    await vi.advanceTimersByTimeAsync(OFFLINE_MEDIA_TIMEOUT_MS);
    expect(isResponseSettled()).toBe(true);

    expect((await fetchEvent.response).status).toBe(503);
    expect(controller.close).toHaveBeenCalledOnce();
  });

  it("returns 503 when IndexedDB reports that storage is unavailable", async () => {
    const controller = new IndexedDbReadController();
    const worker = loadWorker({ indexedDB: controller.indexedDb });

    const fetchEvent = worker.dispatchFetch(
      new Request("https://drivebeats.test/offline-media/track-1"),
    );
    controller.failOpen();

    expect((await fetchEvent.response).status).toBe(503);
  });

  it("returns 404 only after a completed read proves the record is missing", async () => {
    const controller = new IndexedDbReadController();
    const worker = loadWorker({ indexedDB: controller.indexedDb });

    const fetchEvent = worker.dispatchFetch(
      new Request("https://drivebeats.test/offline-media/missing-track"),
    );
    controller.completeOpen();
    await Promise.resolve();
    controller.succeedRead(undefined);
    const isResponseSettled = observeSettlement(fetchEvent.response);
    await Promise.resolve();
    expect(isResponseSettled()).toBe(false);

    controller.completeTransaction();
    expect((await fetchEvent.response).status).toBe(404);
  });

  it("preserves full and byte-range responses for completed records", async () => {
    const controller = new IndexedDbReadController();
    const worker = loadWorker({ indexedDB: controller.indexedDb });
    const record = {
      blob: worker.createWorkerBlob("0123456789", "audio/mpeg"),
      mimeType: "audio/mpeg",
    };

    const fullFetch = worker.dispatchFetch(
      new Request("https://drivebeats.test/offline-media/track-1"),
    );
    controller.completeOpen();
    await Promise.resolve();
    controller.succeedRead(record);
    controller.completeTransaction();
    const fullResponse = await fullFetch.response;

    expect(fullResponse.status).toBe(200);
    expect(fullResponse.headers.get("Content-Length")).toBe("10");
    expect(fullResponse.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(await fullResponse.text()).toBe("0123456789");

    const rangeFetch = worker.dispatchFetch(
      new Request("https://drivebeats.test/offline-media/track-1", {
        headers: { Range: "bytes=2-5" },
      }),
    );
    controller.completeOpen();
    await Promise.resolve();
    controller.succeedRead(record);
    controller.completeTransaction();
    const rangeResponse = await rangeFetch.response;

    expect(rangeResponse.status).toBe(206);
    expect(rangeResponse.headers.get("Content-Range")).toBe("bytes 2-5/10");
    expect(rangeResponse.headers.get("Content-Length")).toBe("4");
    expect(rangeResponse.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(await rangeResponse.text()).toBe("2345");
  });
});

describe("cached media boundaries", () => {
  it.each(["offline-media", "cached-media"])(
    "blocks documents and scripts before reading %s",
    async (prefix) => {
      const worker = loadWorker();
      for (const destination of ["document", "script"]) {
        const request = new Request(`https://drivebeats.test/${prefix}/track`);
        Object.defineProperty(request, "destination", { value: destination });
        const { response } = worker.dispatchFetch(request);
        expect((await response).status).toBe(403);
      }
    },
  );

  it.each([
    [null, 200, "0123456789"],
    ["bytes=-3", 206, "789"],
    ["bytes=8-20", 206, "89"],
    ["bytes=9-", 206, "9"],
    ["bytes=10-", 416, ""],
    ["bytes=1-3,5-7", 416, ""],
    ["bytes=3-5oops", 416, ""],
  ] as const)(
    "serves %s as inert media with the requested bytes",
    async (range, status, body) => {
      const worker = loadWorker();
      const media = await worker.caches.open("drivebeats-media-v1");
      const url = "https://drivebeats.test/cached-media/track";
      await media.put(
        url,
        new Response("0123456789", {
          headers: { "Content-Type": "text/html" },
        }),
      );
      const { response } = worker.dispatchFetch(
        new Request(url, { headers: range ? { Range: range } : {} }),
      );
      const result = await response;
      expect(result.status).toBe(status);
      expect(result.headers.get("Content-Type")).toBe(
        "application/octet-stream",
      );
      expect(result.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(result.headers.get("Cache-Control")).toBe("no-store");
      expect(await result.text()).toBe(body);
    },
  );
});
