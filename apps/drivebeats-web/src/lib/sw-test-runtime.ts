import { Blob as NodeBlob } from "node:buffer";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createContext, runInContext } from "node:vm";
import { vi } from "vitest";

const WORKER_PATH = resolve(process.cwd(), "public/sw.js");
export const SHELL_CACHE_NAME = "drivebeats-shell-v6";
export const IMMUTABLE_ASSET_CACHE_NAME = "drivebeats-assets-v1";
export const OFFLINE_MEDIA_TIMEOUT_MS = 15_000;

type WorkerHandler = (event: unknown) => void;
type RequestInput = Request | string;

function requestKey(input: RequestInput) {
  const url = new URL(
    typeof input === "string" ? input : input.url,
    "https://drivebeats.test",
  );
  return url.pathname + url.search;
}

export function deferred() {
  let resolvePromise: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

class RuntimeCache {
  readonly entries = new Map<string, Response>();
  putBarrier: Promise<void> | undefined;

  async match(input: RequestInput) {
    return this.entries.get(requestKey(input))?.clone();
  }

  async put(input: RequestInput, response: Response) {
    await this.putBarrier;
    this.entries.set(requestKey(input), response.clone());
  }

  async addAll(urls: string[]) {
    for (const url of urls) {
      this.entries.set(url, new Response(url));
    }
  }

  async keys() {
    return [...this.entries.keys()].map(
      (key) => new Request(new URL(key, "https://drivebeats.test")),
    );
  }

  async delete(input: RequestInput) {
    return this.entries.delete(requestKey(input));
  }
}

export class RuntimeCacheStorage {
  readonly stores = new Map<string, RuntimeCache>();

  async open(name: string) {
    let cache = this.stores.get(name);
    if (!cache) {
      cache = new RuntimeCache();
      this.stores.set(name, cache);
    }
    return cache;
  }

  async keys() {
    return [...this.stores.keys()];
  }

  async delete(name: string) {
    return this.stores.delete(name);
  }
}

export class IndexedDbReadController {
  readonly close = vi.fn();
  readonly stores = new Set<string>();
  readonly createObjectStore = vi.fn((name: string) => {
    this.stores.add(name);
  });
  private openRequest:
    | {
        result: unknown;
        error: Error | null;
        onsuccess?: () => void;
        onerror?: () => void;
        onupgradeneeded?: () => void;
      }
    | undefined;
  private readRequest:
    | {
        result: unknown;
        error: Error | null;
        onsuccess?: () => void;
        onerror?: () => void;
      }
    | undefined;
  private transaction:
    | {
        error: Error | null;
        oncomplete?: () => void;
        onabort?: () => void;
        onerror?: () => void;
      }
    | undefined;

  readonly indexedDb = {
    open: () => {
      const request = {
        result: this.createDatabase(),
        error: null,
      };
      this.openRequest = request;
      return request;
    },
  };

  upgrade() {
    this.openRequest?.onupgradeneeded?.();
  }

  completeOpen() {
    this.openRequest?.onsuccess?.();
  }

  failOpen(error = new Error("IndexedDB unavailable")) {
    if (!this.openRequest) {
      throw new Error("The worker has not opened IndexedDB");
    }
    this.openRequest.error = error;
    this.openRequest.onerror?.();
  }

  succeedRead(record: unknown) {
    if (!this.readRequest) {
      throw new Error("The worker has not started an IndexedDB read");
    }
    this.readRequest.result = record;
    this.readRequest.onsuccess?.();
  }

  completeTransaction() {
    this.transaction?.oncomplete?.();
  }

  private createDatabase() {
    return {
      objectStoreNames: {
        contains: (name: string) => this.stores.has(name),
      },
      createObjectStore: this.createObjectStore,
      close: this.close,
      transaction: () => {
        const readRequest = {
          result: undefined,
          error: null,
        };
        const transaction = {
          error: null,
          objectStore: () => ({
            get: () => readRequest,
          }),
        };
        this.readRequest = readRequest;
        this.transaction = transaction;
        return transaction;
      },
    };
  }
}

interface DispatchedFetch {
  response: Promise<Response>;
  lifetimePromises: Promise<unknown>[];
}

export function loadWorker({
  caches = new RuntimeCacheStorage(),
  indexedDB = new IndexedDbReadController().indexedDb,
  fetchImpl = async () => new Response("network"),
}: {
  caches?: RuntimeCacheStorage;
  indexedDB?: { open: () => unknown };
  fetchImpl?: (request: Request) => Promise<Response>;
} = {}) {
  const handlers = new Map<string, WorkerHandler>();
  const workerGlobal = {
    addEventListener: (type: string, handler: WorkerHandler) => {
      handlers.set(type, handler);
    },
    clients: { claim: vi.fn(async () => undefined) },
    location: { origin: "https://drivebeats.test" },
    skipWaiting: vi.fn(),
  };

  const context = createContext({
    Blob: NodeBlob,
    Headers,
    Request,
    Response,
    URL,
    caches,
    clearTimeout,
    console,
    fetch: fetchImpl,
    indexedDB,
    self: workerGlobal,
    setTimeout,
  });
  runInContext(readFileSync(WORKER_PATH, "utf8"), context, {
    filename: WORKER_PATH,
  });

  return {
    caches,
    async dispatchLifecycle(
      type: "install" | "activate" | "message",
      data?: string,
    ) {
      const handler = handlers.get(type);
      if (!handler) throw new Error(`Missing worker handler for ${type}`);
      const work: Promise<unknown>[] = [];
      handler({
        data,
        waitUntil: (promise: Promise<unknown>) => work.push(promise),
      });
      await Promise.all(work);
    },
    createWorkerBlob(text: string, type: string) {
      Object.assign(context, { __blobText: text, __blobType: type });
      const blob = runInContext(
        "new Blob([__blobText], { type: __blobType })",
        context,
      ) as NodeBlob;
      Reflect.deleteProperty(context, "__blobText");
      Reflect.deleteProperty(context, "__blobType");
      return blob;
    },
    dispatchFetch(request: Request): DispatchedFetch {
      const handler = handlers.get("fetch");
      if (!handler) {
        throw new Error("The worker did not register a fetch handler");
      }

      let dispatching = true;
      let response: Promise<Response> | undefined;
      const lifetimePromises: Promise<unknown>[] = [];
      handler({
        request,
        respondWith(value: Promise<Response>) {
          response = Promise.resolve(value);
        },
        waitUntil(value: Promise<unknown>) {
          if (!dispatching) {
            throw new Error("waitUntil was first called after event dispatch");
          }
          lifetimePromises.push(Promise.resolve(value));
        },
      });
      dispatching = false;

      if (!response) {
        throw new Error("The worker did not call respondWith");
      }
      return { response, lifetimePromises };
    },
  };
}
