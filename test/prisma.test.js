import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { prismaAdapter } from "../src/prisma.js";

describe("prismaAdapter", () => {
  test("findUserByEmail memanggil user.findUnique", async () => {
    let args;
    const adapter = prismaAdapter({
      user: { findUnique: async (a) => ((args = a), { email: a.where.email }) },
    });
    const user = await adapter.findUserByEmail("a@mail.com");
    assert.deepEqual(args, { where: { email: "a@mail.com" } });
    assert.deepEqual(user, { email: "a@mail.com" });
  });

  test("createUser mengembalikan true, false pada P2002, dan melempar ulang error lain", async () => {
    const okAdapter = prismaAdapter({ user: { create: async () => ({}) } });
    assert.equal(await okAdapter.createUser({ email: "a@mail.com" }), true);

    const dupAdapter = prismaAdapter({
      user: {
        create: async () => {
          const err = new Error("Unique constraint");
          err.code = "P2002";
          throw err;
        },
      },
    });
    assert.equal(await dupAdapter.createUser({ email: "a@mail.com" }), false);

    const errAdapter = prismaAdapter({
      user: {
        create: async () => {
          throw new Error("Connection lost");
        },
      },
    });
    await assert.rejects(() => errAdapter.createUser({ email: "a@mail.com" }), /Connection lost/);
  });

  test("markVerified mengembalikan true jika count > 0 dan false jika 0", async () => {
    let count = 1;
    let receivedArgs;
    const adapter = prismaAdapter({
      user: {
        updateMany: async (a) => {
          receivedArgs = a;
          return { count };
        },
      },
    });
    assert.equal(await adapter.markVerified("a@mail.com"), true);
    assert.equal(receivedArgs.where.email, "a@mail.com");
    assert.ok(receivedArgs.data.emailVerified instanceof Date);

    count = 0;
    assert.equal(await adapter.markVerified("a@mail.com"), false);
  });

  test("replaceToken menghapus token lama dan membuat token baru dalam $transaction", async () => {
    const calls = [];
    const adapter = prismaAdapter({
      $transaction: async (ops) => ops,
      verificationToken: {
        deleteMany: (a) => (calls.push(["deleteMany", a]), "del"),
        create: (a) => (calls.push(["create", a]), "crt"),
      },
    });
    const expires = new Date();
    await adapter.replaceToken("a@mail.com", "hashed", expires);
    assert.deepEqual(calls, [
      ["deleteMany", { where: { identifier: "a@mail.com" } }],
      ["create", { data: { identifier: "a@mail.com", token: "hashed", expires } }],
    ]);
  });

  test("findToken dan findTokenByEmail memanggil query yang sesuai", async () => {
    let uniqueArgs, firstArgs;
    const adapter = prismaAdapter({
      verificationToken: {
        findUnique: async (a) => ((uniqueArgs = a), null),
        findFirst: async (a) => ((firstArgs = a), null),
      },
    });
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
    const adapter = prismaAdapter({
      verificationToken: {
        deleteMany: async () => ({ count }),
      },
    });
    assert.equal(await adapter.consumeToken("hashed"), true);
    count = 0;
    assert.equal(await adapter.consumeToken("hashed"), false);
  });
});
