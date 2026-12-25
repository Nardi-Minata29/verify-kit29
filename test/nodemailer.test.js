import test from "node:test";
import assert from "node:assert/strict";
import { nodemailerSender } from "../src/nodemailer.js";

test("nodemailerSender memvalidasi parameter wajib", () => {
  const transporter = { sendMail: async () => {} };

  assert.throws(() => nodemailerSender(), /transporter/);
  assert.throws(() => nodemailerSender(null), /transporter/);
  assert.throws(() => nodemailerSender({ from: "a@b.com", appName: "App" }), /transporter/);
  assert.throws(() => nodemailerSender({ transporter: {}, from: "a@b.com", appName: "App" }), /sendMail/);
  assert.throws(() => nodemailerSender({ transporter, from: "", appName: "App" }), /from/);
  assert.throws(() => nodemailerSender({ transporter, from: "a@b.com", appName: "   " }), /appName/);
  assert.throws(() => nodemailerSender({ transporter, from: "a@b.com\r\nBcc: x@y.com", appName: "App" }), /baris baru/);
  assert.throws(() => nodemailerSender({ transporter, from: "a@b.com", appName: "App\nEvil" }), /baris baru/);
  assert.throws(() => nodemailerSender({ transporter, from: "a@b.com\0", appName: "App" }), /kontrol/);
});

test("nodemailerSender memvalidasi to dan skema url saat mengirim", async () => {
  let called = false;
  const transporter = {
    sendMail: async () => {
      called = true;
    },
  };
  const send = nodemailerSender({ transporter, from: "no-reply@example.com", appName: "App" });

  await assert.rejects(() => send(null), /to/);
  await assert.rejects(() => send({ to: "   ", url: "https://example.com/verify" }), /to/);
  await assert.rejects(() => send({ to: "user@example.com\r\nBcc: evil@example.com", url: "https://example.com/verify" }), /kontrol/);
  await assert.rejects(() => send({ to: "user@example.com", url: "bukan-url" }), /url tidak valid/);
  await assert.rejects(() => send({ to: "user@example.com", url: "https://example.com/\nverify" }), /url tidak valid/);
  await assert.rejects(() => send({ to: "user@example.com", url: " https://example.com/verify" }), /url tidak valid/);
  await assert.rejects(() => send({ to: "user@example.com", url: { toString: () => "https://example.com/verify" } }), /url tidak valid/);
  await assert.rejects(() => send({ to: "user@example.com", url: "javascript:alert(1)" }), /http:|https:/);
  await assert.rejects(() => send({ to: "user@example.com", url: "data:text/html,<script>alert(1)</script>" }), /http:|https:/);
  assert.equal(called, false);
});

test("nodemailerSender meng-escape HTML pada appName dan url di body html", async () => {
  let sent;
  const transporter = {
    sendMail: async (msg) => {
      sent = msg;
    },
  };
  const appName = `App <script>alert("x")</script> & 'Co'`;
  const url = `https://example.com/verify?token=abc&next="1"`;
  const send = nodemailerSender({ transporter, from: "no-reply@example.com", appName });

  await send({ to: "user@example.com", url });

  assert.equal(sent.from, "no-reply@example.com");
  assert.equal(sent.to, "user@example.com");
  assert.equal(sent.subject, `Verifikasi email akun ${appName}`);
  assert.equal(sent.text, `Buka tautan ini untuk mengaktifkan akun: ${url}`);
  assert.ok(sent.html.includes("App &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;Co&#39;"));
  assert.ok(sent.html.includes('href="https://example.com/verify?token=abc&amp;next=&quot;1&quot;"'));
  assert.ok(!sent.html.includes("<script>"));
});
