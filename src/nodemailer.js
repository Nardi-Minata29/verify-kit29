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

export function nodemailerSender({ transporter, from, appName } = {}) {
  if (!transporter || typeof transporter.sendMail !== "function") {
    throw new Error("verify-kit: transporter dengan method sendMail wajib diisi");
  }
  if (!isFilled(from) || !isFilled(appName)) {
    throw new Error("verify-kit: from dan appName wajib diisi");
  }

  const safeAppName = escapeHtml(appName);

  return ({ to, url }) =>
    transporter.sendMail({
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
}
