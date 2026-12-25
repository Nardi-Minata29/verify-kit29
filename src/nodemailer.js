const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
const isFilled = (value) => typeof value === "string" && value.trim().length > 0;
const hasControlChars = (value) => /[\x00-\x1f\x7f]/.test(value);

export function nodemailerSender(config = {}) {
  const { transporter, from, appName } = config ?? {};
  if (!transporter || typeof transporter.sendMail !== "function") {
    throw new Error("verify-kit: transporter dengan method sendMail wajib diisi");
  }
  if (!isFilled(from) || !isFilled(appName)) {
    throw new Error("verify-kit: from dan appName wajib diisi");
  }
  if (hasControlChars(from) || hasControlChars(appName)) {
    throw new Error("verify-kit: from dan appName tidak boleh mengandung karakter baris baru atau kontrol");
  }

  const safeAppName = escapeHtml(appName);

  return async (payload = {}) => {
    const { to, url } = payload ?? {};
    if (!isFilled(to) || hasControlChars(to)) {
      throw new Error("verify-kit: to wajib diisi dan tidak boleh mengandung karakter kontrol");
    }
    if (typeof url !== "string" || hasControlChars(url) || url !== url.trim()) {
      throw new Error("verify-kit: url tidak valid");
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error("verify-kit: url tidak valid");
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("verify-kit: url harus menggunakan protokol http: atau https:");
    }

    return transporter.sendMail({
      from,
      to,
      subject: `Verifikasi email akun ${appName}`,
      text: `Buka tautan ini untuk mengaktifkan akun: ${url}`,
      html: `<div style="font-family:Arial,sans-serif;padding:20px">
  <h2>Selamat datang di ${safeAppName}!</h2>
  <p>Klik tombol di bawah untuk mengaktifkan akun kamu.</p>
  <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 24px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">Konfirmasi Email</a>
  <p style="font-size:12px;color:#666">Abaikan email ini jika kamu tidak merasa mendaftar.</p>
</div>`,
    });
  };
}
