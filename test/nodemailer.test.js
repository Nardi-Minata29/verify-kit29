import test from "node:test";
import assert from "node:assert/strict";
import { nodemailerSender } from "../src/nodemailer.js";

test("nodemailerSender memvalidasi parameter wajib", () => {
  const transporter = { sendMail: async () => {} };

  assert.throws(() => nodemailerSender(), /transporter/);
  assert.throws(() => nodemailerSender({ from: "a@b.com", appName: "App" }), /transporter/);
  assert.throws(() => nodemailerSender({ transporter: {}, from: "a@b.com", appName: "App" }), /sendMail/);
  assert.throws(() => nodemailerSender({ transporter, from: "", appName: "App" }), /from/);
  assert.throws(() => nodemailerSender({ transporter, from: "a@b.com", appName: "   " }), /appName/);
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
