/** Settings of the server, see server/src/config.ts. Must be the first import. */
Object.assign(globalThis, { demoEnv: { PUBLIC_URL: new URL(import.meta.env.BASE_URL, globalThis.location?.origin ?? 'http://localhost').href } })
