import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { prismaAdapter } from "../src/prisma.js";

const createPrismaMock = (overrides = {}) => ({
  user: {},
  verificationToken: {},
  $transaction: async (ops) => ops,
  ...overrides,
});

describe("prismaAdapter", () => {
  test("menolak instance prisma yang tidak valid saat inisialisasi", () => {
    assert.throws(() => prismaAdapter(), /instance prisma tidak valid/);
    assert.throws(() => prismaAdapter(null), /instance prisma tidak valid/);
    assert.throws(() => prismaAdapter([]), /instance prisma tidak valid/);
    assert.throws(() => prismaAdapter({}), /instance prisma tidak valid/);
    assert.throws(() => prismaAdapter({ user: {}, verificationToken: {} }), /instance prisma tidak valid/);
    assert.throws(() => prismaAdapter({ user: true, verificationToken: {}, $transaction: async () => {} }), /instance prisma tidak valid/);
    assert.throws(() => prismaAdapter({ user: {}, verificationToken: "x", $transaction: async () => {} }), /instance prisma tidak valid/);
    assert.throws(() => prismaAdapter({ user: {}, verificationToken: {}, $transaction: "bukan-fungsi" }), /instance prisma tidak valid/);
  });

  test("findUserByEmail memanggil user.findUnique", async () => {
    let args;
    const adapter = prismaAdapter(
      createPrismaMock({
        user: { findUnique: async (a) => ((args = a), { email: a.where.email }) },
      })
    );
    const user = await adapter.findUserByEmail("a@mail.com");
    assert.deepEqual(args, { where: { email: "a@mail.com" } });
    assert.deepEqual(user, { email: "a@mail.com" });
  });

  test("createUser mengembalikan true, false pada P2002, dan melempar ulang error lain", async () => {
    const okAdapter = prismaAdapter(createPrismaMock({ user: { create: async () => ({}) } }));
    assert.equal(await okAdapter.createUser({ email: "a@mail.com" }), true);

    const dupAdapter = prismaAdapter(
      createPrismaMock({
        user: {
          create: async () => {
            const err = new Error("Unique constraint");
            err.code = "P2002";
            throw err;
          },
        },
      })
    );
    assert.equal(await dupAdapter.createUser({ email: "a@mail.com" }), false);

    const errAdapter = prismaAdapter(
      createPrismaMock({
        user: {
          create: async () => {
            throw new Error("Connection lost");
          },
        },
      })
    );
    await assert.rejects(() => errAdapter.createUser({ email: "a@mail.com" }), /Connection lost/);

    for (const badError of [null, undefined]) {
      const nullErrAdapter = prismaAdapter(
        createPrismaMock({
          user: {
            create: async () => {
              throw badError;
            },
          },
        })
      );
      await assert.rejects(() => nullErrAdapter.createUser({ email: "a@mail.com" }), (err) => err === badError);
    }
  });

  test("markVerified mengembalikan true jika count > 0 dan false jika 0", async () => {
    let count = 1;
    let receivedArgs;
    const adapter = prismaAdapter(
      createPrismaMock({
        user: {
          updateMany: async (a) => {
            receivedArgs = a;
            return { count };
          },
        },
      })
    );
    assert.equal(await adapter.markVerified("a@mail.com"), true);
    assert.equal(receivedArgs.where.email, "a@mail.com");
    assert.ok(receivedArgs.data.emailVerified instanceof Date);

    count = 0;
    assert.equal(await adapter.markVerified("a@mail.com"), false);
  });

  test("replaceToken menghapus token lama dan membuat token baru dalam $transaction", async () => {
    const calls = [];
    const adapter = prismaAdapter(
      createPrismaMock({
        $transaction: async (ops) => ops,
        verificationToken: {
          deleteMany: (a) => (calls.push(["deleteMany", a]), "del"),
          create: (a) => (calls.push(["create", a]), "crt"),
        },
      })
    );
    const expires = new Date();
    await adapter.replaceToken("a@mail.com", "hashed", expires);
    assert.deepEqual(calls, [
      ["deleteMany", { where: { identifier: "a@mail.com" } }],
      ["create", { data: { identifier: "a@mail.com", token: "hashed", expires } }],
    ]);
  });

  test("findToken dan findTokenByEmail memanggil query yang sesuai", async () => {
    let uniqueArgs, firstArgs;
    const adapter = prismaAdapter(
      createPrismaMock({
        verificationToken: {
          findUnique: async (a) => ((uniqueArgs = a), null),
          findFirst: async (a) => ((firstArgs = a), null),
        },
      })
    );
    await adapter.findToken("hashed");
    assert.deepEqual(uniqueArgs, { where: { token: "hashed" } });

    await adapter.findTokenByEmail("a@mail.com");
    assert.deepEqual(firstArgs, {
      where: { identifier: "a@mail.com" },
      orderBy: { expires: "desc" },
    });
  });

  test("consumeToken mengembalikan true hanya jika count === 1", async () => {
    let count = 1;
    const adapter = prismaAdapter(
      createPrismaMock({
        verificationToken: {
          deleteMany: async () => ({ count }),
        },
      })
    );
    assert.equal(await adapter.consumeToken("hashed"), true);
    count = 0;
    assert.equal(await adapter.consumeToken("hashed"), false);
  });

  test("deleteExpiredTokens memanggil deleteMany dengan expires lt dan mengembalikan count", async () => {
    let receivedArgs;
    const adapter = prismaAdapter(
      createPrismaMock({
        verificationToken: {
          deleteMany: async (a) => {
            receivedArgs = a;
            return { count: 3 };
          },
        },
      })
    );

    const now = new Date("2026-01-01T00:00:00.000Z");
    assert.equal(await adapter.deleteExpiredTokens(now), 3);
    assert.deepEqual(receivedArgs, { where: { expires: { lt: now } } });

    const before = Date.now();
    assert.equal(await adapter.deleteExpiredTokens(), 3);
    const after = Date.now();
    assert.ok(receivedArgs.where.expires.lt instanceof Date);
    assert.ok(receivedArgs.where.expires.lt.getTime() >= before);
    assert.ok(receivedArgs.where.expires.lt.getTime() <= after);

    for (const invalidNow of [null, new Date("invalid"), Date.now(), "2026-01-01"]) {
      await assert.rejects(
        () => adapter.deleteExpiredTokens(invalidNow),
        /verify-kit: now harus berupa Date yang valid/
      );
    }
  });
});
