import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";

const hashToken = (t) => createHash("sha256").update(t).digest("hex");
const isFilled = (v) => typeof v === "string" && v.trim().length > 0;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const toTimestamp = (value) => {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  if (typeof value === "string" && value.trim().length > 0) return new Date(value).getTime();
  return NaN;
};
const json = (body, status) => Response.json(body, { status });
const serverError = () =>
  json({ error: "server_error", message: "Terjadi kesalahan, coba lagi nanti." }, 500);
const readBody = async (req) => {
  try { return (await req.json()) ?? {}; } catch { return {}; }
};

const REQUIRED_ADAPTER_METHODS = [
  "findUserByEmail",
  "createUser",
  "markVerified",
  "replaceToken",
  "findToken",
  "findTokenByEmail",
  "consumeToken",
];

export function createEmailVerification(config = {}) {
  const {
    adapter,
    sendEmail,
    baseUrl,
    verifyPath = "/api/verify",
    redirectPath = "/login",
    expiresInMs = 60 * 60 * 1000,
    resendCooldownMs = 60 * 1000,
    minPasswordLength = 8,
  } = config ?? {};

  if (!adapter || !sendEmail || !baseUrl) {
    throw new Error("verify-kit: adapter, sendEmail, dan baseUrl wajib diisi");
  }
  if (typeof adapter !== "object" || Array.isArray(adapter)) {
    throw new Error("verify-kit: adapter harus berupa objek");
  }
  for (const method of REQUIRED_ADAPTER_METHODS) {
    if (typeof adapter[method] !== "function") {
      throw new Error(`verify-kit: adapter harus memiliki method ${method}`);
    }
  }
  if (typeof sendEmail !== "function") {
    throw new Error("verify-kit: sendEmail harus berupa fungsi");
  }

  let parsedBaseUrl;
  try {
    parsedBaseUrl = new URL(baseUrl);
  } catch {
    throw new Error("verify-kit: baseUrl harus berupa URL yang valid");
  }
  if (parsedBaseUrl.protocol !== "http:" && parsedBaseUrl.protocol !== "https:") {
    throw new Error("verify-kit: baseUrl harus menggunakan protokol http: atau https:");
  }

  for (const [name, path] of [["verifyPath", verifyPath], ["redirectPath", redirectPath]]) {
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
      throw new Error(`verify-kit: ${name} harus berupa path relatif yang diawali '/' dan tidak diawali '//'`);
    }
    let resolved;
    try {
      resolved = new URL(path, parsedBaseUrl);
    } catch {
      throw new Error(`verify-kit: ${name} tidak valid`);
    }
    if (resolved.origin !== parsedBaseUrl.origin) {
      throw new Error(`verify-kit: ${name} tidak boleh mengarah ke domain eksternal`);
    }
  }

  if (!Number.isFinite(expiresInMs) || expiresInMs <= 0) {
    throw new Error("verify-kit: expiresInMs harus berupa angka lebih dari 0");
  }
  if (!Number.isFinite(resendCooldownMs) || resendCooldownMs < 0) {
    throw new Error("verify-kit: resendCooldownMs harus berupa angka >= 0");
  }
  if (!Number.isInteger(minPasswordLength) || minPasswordLength < 1 || minPasswordLength > 72) {
    throw new Error("verify-kit: minPasswordLength harus berupa bilangan bulat antara 1 dan 72");
  }

  async function issueToken(email) {
    const token = randomBytes(32).toString("hex");
    await adapter.replaceToken(email, hashToken(token), new Date(Date.now() + expiresInMs));
    const url = new URL(verifyPath, baseUrl);
    url.searchParams.set("token", token);
    await sendEmail({ to: email, url: url.toString() });
  }

  async function register(request) {
    try {
      const { name, email, password } = await readBody(request);
      if (![name, email, password].every(isFilled)) {
        return json({ error: "invalid_request", message: "Semua kolom wajib diisi." }, 400);
      }
      const cleanName = name.trim();
      if (cleanName.length > 100) {
        return json({ error: "invalid_request", message: "Nama maksimal 100 karakter." }, 400);
      }
      const cleanEmail = email.trim().toLowerCase();
      if (cleanEmail.length > 254 || !EMAIL_REGEX.test(cleanEmail)) {
        return json({ error: "invalid_email", message: "Format email tidak valid." }, 400);
      }
      // bcrypt hanya membaca 72 byte pertama
      if (password.length < minPasswordLength || Buffer.byteLength(password) > 72) {
        return json({ error: "invalid_password", message: `Password minimal ${minPasswordLength} karakter, maksimal 72 byte.` }, 400);
      }

      const created =
        !(await adapter.findUserByEmail(cleanEmail)) &&
        (await adapter.createUser({
          name: cleanName,
          email: cleanEmail,
          password: await bcrypt.hash(password, 10),
        }));
      if (!created) {
        return json({ error: "email_taken", message: "Email sudah terdaftar." }, 409);
      }

      try {
        await issueToken(cleanEmail);
      } catch (error) {
        console.error("verify-kit: gagal kirim email", error);
        return json({ message: "Akun dibuat, tapi email gagal dikirim. Silakan kirim ulang.", emailSent: false }, 201);
      }
      return json({ message: "Registrasi berhasil. Cek email kamu.", emailSent: true }, 201);
    } catch (error) {
      console.error("verify-kit: register", error);
      return serverError();
    }
  }

  async function verify(request) {
    const redirect = (key, value) => {
      const url = new URL(redirectPath, baseUrl);
      url.searchParams.set(key, value);
      return Response.redirect(url, 302);
    };
    try {
      const token = new URL(request.url).searchParams.get("token");
      if (!token) return redirect("error", "missing_token");
      if (token.length > 256) return redirect("error", "invalid_token");

      const hashed = hashToken(token);
      const record = await adapter.findToken(hashed);
      if (!record) return redirect("error", "invalid_token");

      const expiresAt = toTimestamp(record.expires);
      if (Number.isNaN(expiresAt) || expiresAt < Date.now()) {
        try {
          await adapter.consumeToken(hashed);
        } catch (error) {
          console.error("verify-kit: gagal hapus token kedaluwarsa", error);
        }
        return redirect("error", "invalid_token");
      }

      // false berarti token sudah dipakai request lain
      if (!(await adapter.consumeToken(hashed))) return redirect("error", "invalid_token");
      if (!(await adapter.markVerified(record.identifier))) return redirect("error", "user_not_found");

      return redirect("success", "verified");
    } catch (error) {
      console.error("verify-kit: verify", error);
      return redirect("error", "server_error");
    }
  }

  async function resend(request) {
    // Jawaban selalu sama supaya orang lain tidak bisa mengecek email terdaftar
    const reply = () =>
      json({ message: "Jika akun belum terverifikasi, email akan dikirim." }, 200);
    try {
      const { email } = await readBody(request);
      if (!isFilled(email)) {
        return json({ error: "invalid_request", message: "Email wajib diisi." }, 400);
      }
      const cleanEmail = email.trim().toLowerCase();
      if (cleanEmail.length > 254 || !EMAIL_REGEX.test(cleanEmail)) return reply();
      const user = await adapter.findUserByEmail(cleanEmail);
      if (!user || user.emailVerified) return reply();

      const last = await adapter.findTokenByEmail(cleanEmail);
      const lastExpiresAt = last ? toTimestamp(last.expires) : NaN;
      const sentAt = Number.isNaN(lastExpiresAt) ? 0 : lastExpiresAt - expiresInMs;
      if (Date.now() - sentAt >= resendCooldownMs) await issueToken(cleanEmail);
      return reply();
    } catch (error) {
      console.error("verify-kit: resend", error);
      return reply();
    }
  }

  return { register, verify, resend };
}
