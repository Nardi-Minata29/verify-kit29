import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createEmailVerification } from "../src/index.js";

function setup(options = {}) {
  const { formatExpires = (d) => d, ...kitOptions } = options;
  const users = new Map(), tokens = new Map(), mails = [];
  const adapter = {
    findUserByEmail: async (e) => users.get(e),
    createUser: async (u) => (users.set(u.email, u), true),
    markVerified: async (e) => {
      const user = users.get(e);
      if (!user) return false;
      user.emailVerified = new Date();
      return true;
    },
    replaceToken: async (identifier, token, expires) => {
      for (const [key, value] of tokens) {
        if (value.identifier === identifier) tokens.delete(key);
      }
      tokens.set(token, { identifier, expires: formatExpires(expires) });
    },
    findToken: async (t) => tokens.get(t),
    findTokenByEmail: async (e) => [...tokens.values()].find((t) => t.identifier === e),
    consumeToken: async (t) => tokens.delete(t),
  };
  const kit = createEmailVerification({
    adapter,
    baseUrl: "http://localhost:3000",
    sendEmail: async (m) => mails.push(m),
    ...kitOptions,
  });
  return { kit, users, tokens, mails, adapter };
}

const post = (body) =>
  new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const account = { name: "A", email: "A@mail.com ", password: "rahasia123" };

describe("alur dasar & konfigurasi", () => {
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

  const stubAdapter = {
    findUserByEmail: async () => null,
    createUser: async () => true,
    markVerified: async () => true,
    replaceToken: async () => {},
    findToken: async () => null,
    findTokenByEmail: async () => null,
    consumeToken: async () => true,
  };

  test("validasi konfigurasi awal menolak config, adapter, dan sendEmail tidak valid", () => {
    const base = { adapter: stubAdapter, sendEmail: async () => {}, baseUrl: "http://localhost:3000" };

    assert.throws(() => createEmailVerification(), /verify-kit:/);
    assert.throws(() => createEmailVerification(null), /verify-kit:/);
    assert.throws(() => createEmailVerification({ ...base, sendEmail: "bukan-fungsi" }), /sendEmail/);
    assert.throws(() => createEmailVerification({ ...base, adapter: "bukan-objek" }), /adapter harus berupa objek/);
    assert.throws(() => createEmailVerification({ ...base, adapter: [] }), /adapter harus berupa objek/);
    assert.throws(() => createEmailVerification({ ...base, adapter: () => {} }), /adapter harus berupa objek/);
    assert.throws(() => createEmailVerification({ ...base, adapter: { ...stubAdapter, findToken: 123 } }), /findToken/);

    for (const method of Object.keys(stubAdapter)) {
      const incompleteAdapter = { ...stubAdapter };
      delete incompleteAdapter[method];
      assert.throws(() => createEmailVerification({ ...base, adapter: incompleteAdapter }), new RegExp(method));
    }
  });

  test("validasi konfigurasi awal menolak baseUrl, path, dan opsi angka tidak valid", () => {
    const base = { adapter: stubAdapter, sendEmail: async () => {}, baseUrl: "http://localhost:3000" };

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
});

describe("register edge cases", () => {
  test("menolak kolom kosong dan body JSON rusak/kosong dengan 400", async () => {
    const { kit } = setup();

    assert.equal((await kit.register(post({ name: "A", email: "a@mail.com" }))).status, 400);
    assert.equal((await kit.register(post({ name: "   ", email: "a@mail.com", password: "rahasia123" }))).status, 400);

    const brokenJson = new Request("http://localhost/api", { method: "POST", body: "{bukan json" });
    assert.equal((await kit.register(brokenJson)).status, 400);

    const emptyBody = new Request("http://localhost/api", { method: "POST" });
    assert.equal((await kit.register(emptyBody)).status, 400);
  });

  test("menolak format email tidak valid dan password di luar batas", async () => {
    const { kit } = setup({ minPasswordLength: 8 });

    assert.equal((await kit.register(post({ ...account, email: "bukan-email" }))).status, 400);
    assert.equal((await kit.register(post({ ...account, password: "123" }))).status, 400);
    assert.equal((await kit.register(post({ ...account, password: "a".repeat(73) }))).status, 400);
    // 19 emoji x 4 byte = 76 byte UTF-8 (> 72 byte walau .length < 72)
    assert.equal((await kit.register(post({ ...account, password: "🔒".repeat(19) }))).status, 400);
  });

  test("menerima password tepat 72 byte UTF-8", async () => {
    const { kit, users } = setup();

    const ascii72 = await kit.register(post({ name: "A", email: "ascii72@mail.com", password: "a".repeat(72) }));
    assert.equal(ascii72.status, 201);
    assert.equal((await ascii72.json()).emailSent, true);
    assert.ok(users.has("ascii72@mail.com"));

    // 18 emoji x 4 byte = 72 byte UTF-8
    const emoji72 = await kit.register(post({ name: "B", email: "emoji72@mail.com", password: "🔒".repeat(18) }));
    assert.equal(emoji72.status, 201);
    assert.equal((await emoji72.json()).emailSent, true);
    assert.ok(users.has("emoji72@mail.com"));
  });

  test("menolak name dan email yang melebihi batas panjang dengan 400", async () => {
    const { kit } = setup();

    const longNameRes = await kit.register(post({ ...account, name: "a".repeat(101) }));
    assert.equal(longNameRes.status, 400);
    assert.equal((await longNameRes.json()).error, "invalid_request");

    const longEmailRes = await kit.register(post({ ...account, email: `${"a".repeat(246)}@mail.com` }));
    assert.equal(longEmailRes.status, 400);
    assert.equal((await longEmailRes.json()).error, "invalid_email");

    const maxNameRes = await kit.register(post({ ...account, name: `  ${"a".repeat(100)}  ` }));
    assert.equal(maxNameRes.status, 201);

    const maxEmailRes = await kit.register(post({ ...account, email: `${"a".repeat(245)}@mail.com` }));
    assert.equal(maxEmailRes.status, 201);
  });

  test("sendEmail gagal tetap mengembalikan 201 dengan emailSent: false", async () => {
    const { kit } = setup({
      sendEmail: async () => {
        throw new Error("SMTP down");
      },
    });
    const res = await kit.register(post(account));
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.emailSent, false);
  });

  test("error tak terduga pada adapter mengembalikan 500", async () => {
    const { kit, adapter } = setup();
    adapter.findUserByEmail = async () => {
      throw new Error("DB error");
    };
    const res = await kit.register(post(account));
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.error, "server_error");
  });
});

describe("verify & expires edge cases", () => {
  test("verify() dan resend() mendukung expires bertipe ISO string dan timestamp", async () => {
    for (const formatExpires of [(d) => d.toISOString(), (d) => d.getTime()]) {
      const { kit, mails } = setup({ formatExpires });

      await kit.register(post(account));
      await kit.resend(post({ email: "a@mail.com" }));
      assert.equal(mails.length, 1);

      const res = await kit.verify(new Request(mails[0].url));
      assert.match(res.headers.get("location"), /success=verified/);
    }
  });

  test("verify() menolak token kosong, kedaluwarsa, dan expires tidak valid", async () => {
    const { kit, tokens, mails } = setup();

    const missing = await kit.verify(new Request("http://localhost:3000/api/verify"));
    assert.match(missing.headers.get("location"), /error=missing_token/);

    await kit.register(post(account));
    const tokenKey = [...tokens.keys()][0];

    for (const badExpires of [new Date(Date.now() - 1000), new Date(Date.now() - 1000).toISOString(), Date.now() - 1000, "invalid-date", null]) {
      tokens.set(tokenKey, { identifier: "a@mail.com", expires: badExpires });
      const res = await kit.verify(new Request(mails[0].url));
      assert.match(res.headers.get("location"), /error=invalid_token/);
      assert.equal(tokens.has(tokenKey), false);
    }
  });

  test("verify() redirect user_not_found jika user hilang dan server_error jika adapter throw", async () => {
    const { kit, users, mails, adapter } = setup();
    await kit.register(post(account));
    users.delete("a@mail.com");
    const notFound = await kit.verify(new Request(mails[0].url));
    assert.match(notFound.headers.get("location"), /error=user_not_found/);

    adapter.findToken = async () => {
      throw new Error("DB error");
    };
    const errRes = await kit.verify(new Request(mails[0].url));
    assert.match(errRes.headers.get("location"), /error=server_error/);
  });

  test("verify() langsung menolak token > 256 karakter tanpa memanggil adapter.findToken", async () => {
    const { kit, adapter } = setup();
    let findTokenCalled = false;
    adapter.findToken = async () => {
      findTokenCalled = true;
      return null;
    };

    const res = await kit.verify(new Request(`http://localhost:3000/api/verify?token=${"a".repeat(257)}`));
    assert.match(res.headers.get("location"), /error=invalid_token/);
    assert.equal(findTokenCalled, false);

    const maxLenRes = await kit.verify(new Request(`http://localhost:3000/api/verify?token=${"a".repeat(256)}`));
    assert.match(maxLenRes.headers.get("location"), /error=invalid_token/);
    assert.equal(findTokenCalled, true);
  });

  test("verify() tidak memanggil consumeToken saat token tidak ada dan tetap redirect invalid_token jika cleanup gagal", async () => {
    const { kit, tokens, mails, adapter } = setup();
    let consumeCalled = false;
    const originalConsume = adapter.consumeToken;
    adapter.consumeToken = async (t) => {
      consumeCalled = true;
      return originalConsume(t);
    };

    const unknownRes = await kit.verify(new Request("http://localhost:3000/api/verify?token=tidak-ada"));
    assert.match(unknownRes.headers.get("location"), /error=invalid_token/);
    assert.equal(consumeCalled, false);

    await kit.register(post(account));
    const tokenKey = [...tokens.keys()][0];
    tokens.set(tokenKey, { identifier: "a@mail.com", expires: new Date(Date.now() - 1000) });
    adapter.consumeToken = async () => {
      throw new Error("Cleanup failed");
    };

    const expiredRes = await kit.verify(new Request(mails[0].url));
    assert.match(expiredRes.headers.get("location"), /error=invalid_token/);
  });
});

describe("resend edge cases", () => {
  test("email kosong ditolak 400; email tidak terdaftar dan sudah terverifikasi tetap 200", async () => {
    const { kit, mails, users } = setup({ resendCooldownMs: 0 });

    assert.equal((await kit.resend(post({ email: "   " }))).status, 400);

    const unknownRes = await kit.resend(post({ email: "tidakada@mail.com" }));
    assert.equal(unknownRes.status, 200);
    assert.equal(mails.length, 0);

    await kit.register(post(account));
    users.get("a@mail.com").emailVerified = new Date();
    const verifiedRes = await kit.resend(post({ email: "a@mail.com" }));
    assert.equal(verifiedRes.status, 200);
    assert.equal(mails.length, 1);
  });

  test("resend setelah cooldown mengirim token baru dan membatalkan token lama", async () => {
    const { kit, mails, tokens } = setup({ resendCooldownMs: 0 });
    await kit.register(post(account));
    const firstUrl = mails[0].url;

    const res = await kit.resend(post({ email: "a@mail.com" }));
    assert.equal(res.status, 200);
    assert.equal(mails.length, 2);
    assert.equal(tokens.size, 1);

    const oldRes = await kit.verify(new Request(firstUrl));
    assert.match(oldRes.headers.get("location"), /error=invalid_token/);

    const newRes = await kit.verify(new Request(mails[1].url));
    assert.match(newRes.headers.get("location"), /success=verified/);
  });

  test("resend tidak crash jika expires token lama tidak valid", async () => {
    const { kit, mails, tokens } = setup({ resendCooldownMs: 60_000 });
    await kit.register(post(account));
    const tokenKey = [...tokens.keys()][0];
    tokens.set(tokenKey, { identifier: "a@mail.com", expires: "invalid-date" });

    const res = await kit.resend(post({ email: "a@mail.com" }));
    assert.equal(res.status, 200);
    assert.equal(mails.length, 2);
  });

  test("resend() mengabaikan email tidak valid atau > 254 karakter tanpa memanggil adapter.findUserByEmail", async () => {
    const { kit, adapter } = setup();
    let findUserCalled = false;
    adapter.findUserByEmail = async () => {
      findUserCalled = true;
      return null;
    };

    assert.equal((await kit.resend(post({ email: "bukan-email" }))).status, 200);
    assert.equal((await kit.resend(post({ email: `${"a".repeat(246)}@mail.com` }))).status, 200);
    assert.equal(findUserCalled, false);
  });

  test("resend() tetap mengembalikan 200 saat adapter melempar error", async () => {
    const { kit, adapter } = setup();
    adapter.findUserByEmail = async () => {
      throw new Error("DB error");
    };

    const res = await kit.resend(post({ email: "a@mail.com" }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.message, "Jika akun belum terverifikasi, email akan dikirim.");
  });
});
