import test from "node:test";
import assert from "node:assert/strict";
import { createEmailVerification } from "../src/index.js";

function setup() {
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
  const kit = createEmailVerification({ adapter, baseUrl: "http://localhost:3000", sendEmail: async (m) => mails.push(m) });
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
