import test from "node:test";
import assert from "node:assert/strict";
import { createEmailVerification } from "../src/index.js";
import { prismaAdapter } from "../src/prisma.js";

function setup(options = {}) {
  const users = new Map(), tokens = new Map(), mails = [];
  const adapter = {
    findUserByEmail: async (e) => users.get(e),
    createUser: async (u) => (users.set(u.email, u), true),
    markVerified: async (e) => (users.get(e).emailVerified = new Date(), true),
    replaceToken: async (identifier, token, expires) => tokens.set(token, { identifier, expires }),
    findToken: async (t) => tokens.get(t),
    findTokenByEmail: async (e) => [...tokens.values()].find((t) => t.identifier === e),
    consumeToken: async (t) => tokens.delete(t),
  };
  const kit = createEmailVerification({
    adapter,
    baseUrl: "http://localhost:3000",
    sendEmail: async (m) => mails.push(m),
    ...options,
  });
  return { kit, users, mails };
}
const post = (body) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const account = { name: "A", email: "A@mail.com ", password: "rahasia123" };

test("register, verifikasi, dan token sekali pakai", async () => {
  const { kit, users, mails } = setup();
  assert.equal((await kit.register(post(account))).status, 201);
  const req = new Request(mails[0].url);
  assert.match((await kit.verify(req)).headers.get("location"), /success=verified/);
  assert.ok(users.get("a@mail.com").emailVerified);
  assert.match((await kit.verify(req)).headers.get("location"), /invalid_token/);
});

test("email ganda ditolak dan resend dibatasi", async () => {
  const { kit, mails } = setup();
  await kit.register(post(account));
  assert.equal((await kit.register(post(account))).status, 409);
  await kit.resend(post({ email: "a@mail.com" }));
  assert.equal(mails.length, 1);
});

test("validasi konfigurasi awal menolak baseUrl, path, dan opsi angka tidak valid", () => {
  const base = { adapter: {}, sendEmail: async () => {}, baseUrl: "http://localhost:3000" };

  assert.throws(() => createEmailVerification({ ...base, baseUrl: "localhost:3000" }), /baseUrl/);
  assert.throws(() => createEmailVerification({ ...base, baseUrl: "ftp://localhost:3000" }), /http:|https:/);

  assert.throws(() => createEmailVerification({ ...base, redirectPath: "//evil.com" }), /redirectPath/);
  assert.throws(() => createEmailVerification({ ...base, redirectPath: "/\\evil.com" }), /redirectPath/);
  assert.throws(() => createEmailVerification({ ...base, redirectPath: "/\n/evil.com" }), /redirectPath/);
  assert.throws(() => createEmailVerification({ ...base, redirectPath: "https://evil.com" }), /redirectPath/);
  assert.throws(() => createEmailVerification({ ...base, verifyPath: "//evil.com/verify" }), /verifyPath/);
  assert.throws(() => createEmailVerification({ ...base, verifyPath: "/\\evil.com" }), /verifyPath/);
  assert.throws(() => createEmailVerification({ ...base, verifyPath: "api/verify" }), /verifyPath/);

  assert.throws(() => createEmailVerification({ ...base, expiresInMs: 0 }), /expiresInMs/);
  assert.throws(() => createEmailVerification({ ...base, expiresInMs: NaN }), /expiresInMs/);
  assert.throws(() => createEmailVerification({ ...base, resendCooldownMs: -1 }), /resendCooldownMs/);
  assert.throws(() => createEmailVerification({ ...base, minPasswordLength: 0 }), /minPasswordLength/);
  assert.throws(() => createEmailVerification({ ...base, minPasswordLength: 1.5 }), /minPasswordLength/);
  assert.throws(() => createEmailVerification({ ...base, minPasswordLength: 73 }), /minPasswordLength/);
});

test("verify() mempertahankan query parameter bawaan pada redirectPath", async () => {
  const { kit, mails } = setup({ redirectPath: "/login?from=app" });

  await kit.register(post(account));
  const okRes = await kit.verify(new Request(mails[0].url));
  assert.equal(okRes.headers.get("location"), "http://localhost:3000/login?from=app&success=verified");

  const errRes = await kit.verify(new Request("http://localhost:3000/api/verify"));
  assert.equal(errRes.headers.get("location"), "http://localhost:3000/login?from=app&error=missing_token");
});

test("verify() dan resend() mendukung expires bertipe ISO string dan timestamp", async () => {
  for (const formatExpires of [(d) => d.toISOString(), (d) => d.getTime()]) {
    const users = new Map(), tokens = new Map(), mails = [];
    const adapter = {
      findUserByEmail: async (e) => users.get(e),
      createUser: async (u) => (users.set(u.email, u), true),
      markVerified: async (e) => (users.get(e).emailVerified = new Date(), true),
      replaceToken: async (identifier, token, expires) =>
        tokens.set(token, { identifier, expires: formatExpires(expires) }),
      findToken: async (t) => tokens.get(t),
      findTokenByEmail: async (e) => [...tokens.values()].find((t) => t.identifier === e),
      consumeToken: async (t) => tokens.delete(t),
    };
    const kit = createEmailVerification({
      adapter,
      baseUrl: "http://localhost:3000",
      sendEmail: async (m) => mails.push(m),
    });

    await kit.register(post(account));
    await kit.resend(post({ email: "a@mail.com" }));
    assert.equal(mails.length, 1);

    const res = await kit.verify(new Request(mails[0].url));
    assert.match(res.headers.get("location"), /success=verified/);
  }
});

test("prismaAdapter.findTokenByEmail mengurutkan berdasarkan expires desc", async () => {
  let receivedArgs;
  const mockPrisma = {
    verificationToken: {
      findFirst: async (args) => {
        receivedArgs = args;
        return null;
      },
    },
  };
  const adapter = prismaAdapter(mockPrisma);
  await adapter.findTokenByEmail("a@mail.com");
  assert.deepEqual(receivedArgs, {
    where: { identifier: "a@mail.com" },
    orderBy: { expires: "desc" },
  });
});
