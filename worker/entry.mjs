// Cloudflare entry point (wrangler main). Logic lives in app.mjs and store.mjs so Node can test it.
import { DurableObject } from "cloudflare:workers";
import { handle, tick } from "./app.mjs";
import { Store, STORE_METHODS } from "./store.mjs";

export class ReneeStore extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.store = new Store(ctx.storage); }
  call(method, args) {
    if (!STORE_METHODS.includes(method)) throw new Error("unknown method");
    return this.store[method](...args);
  }
}

export default {
  fetch: (request, env) => handle(request, env),
  scheduled: (event, env, ctx) => ctx.waitUntil(tick(env, new Date(event.scheduledTime))),
};
