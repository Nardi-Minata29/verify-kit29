export function nodemailerSender({ transporter, from, appName }) {
  return ({ to, url }) =>
    transporter.sendMail({
      from,
      to,
      subject: `Verifikasi email akun ${appName}`,
      text: `Buka tautan ini untuk mengaktifkan akun: ${url}`,
      html: `<div style="font-family:Arial,sans-serif;padding:20px">
  <h2>Selamat datang di ${appName}!</h2>
  <p>Klik tombol di bawah untuk mengaktifkan akun kamu.</p>
  <a href="${url}" style="display:inline-block;padding:12px 24px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">Konfirmasi Email</a>
  <p style="font-size:12px;color:#666">Abaikan email ini jika kamu tidak merasa mendaftar.</p>
</div>`,
    });
}
