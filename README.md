# verify-kit

Register + verifikasi email untuk Next.js (App Router), dengan Prisma.

Fitur: token di-hash, sekali pakai, ada kedaluwarsa, kirim ulang dengan jeda, adapter database dan pengirim email bisa diganti.

## Pemakaian

`service/verifier.js`

```js
import nodemailer from "nodemailer";
import prisma from "@/service/prisma";
import { createEmailVerification } from "verify-kit";
import { prismaAdapter } from "verify-kit/prisma";
import { nodemailerSender } from "verify-kit/nodemailer";

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
});

export const verifier = createEmailVerification({
  adapter: prismaAdapter(prisma),
  sendEmail: nodemailerSender({
    transporter,
    from: `"CuyAnimeList" <${process.env.EMAIL_USER}>`,
    appName: "CuyAnimeList",
  }),
  baseUrl: process.env.NEXT_PUBLIC_APP_URL,
  verifyPath: "/api/v1/verify",
});
```

Route (masing-masing di file `route.js` sendiri):

`app/api/register/route.js`

```js
import { verifier } from "@/service/verifier";
export const POST = verifier.register;
```

`app/api/verify/route.js`

```js
import { verifier } from "@/service/verifier";
export const GET = verifier.verify;
```

`app/api/resend/route.js`

```js
import { verifier } from "@/service/verifier";
export const POST = verifier.resend;
```

## Opsi `createEmailVerification`

| Opsi | Wajib | Default | Keterangan |
| --- | --- | --- | --- |
| `adapter` | Ya | - | Adapter database (contoh: `prismaAdapter(prisma)`). |
| `sendEmail` | Ya | - | Fungsi pengirim email `({ to, url }) => Promise<void>` (contoh: `nodemailerSender(...)`). |
| `baseUrl` | Ya | - | URL dasar aplikasi dengan protokol `http:` atau `https:`. |
| `verifyPath` | Tidak | `"/api/verify"` | Path relatif untuk endpoint verifikasi (diawali `/`, tidak boleh `//` atau `\`). |
| `redirectPath` | Tidak | `"/login"` | Path relatif tujuan redirect setelah verifikasi (mendukung query parameter bawaan, mis. `/login?from=app`). |
| `expiresInMs` | Tidak | `3600000` (1 jam) | Masa berlaku token dalam milidetik (`> 0`). |
| `resendCooldownMs` | Tidak | `60000` (1 menit) | Jeda minimum sebelum kirim ulang email verifikasi per email (`>= 0`). |
| `minPasswordLength` | Tidak | `8` | Panjang minimum password (bilangan bulat `1`–`72`, menyesuaikan batas 72 byte bcrypt). |

## Perilaku Endpoint

### `register` (`POST`)
Menerima JSON `{ name, email, password }`:
- `201`: `{ message, emailSent: true }` jika akun dibuat dan email terkirim.
- `201`: `{ message, emailSent: false }` jika akun dibuat namun pengiriman email gagal.
- `400`: `{ error: "invalid_request" | "invalid_email" | "invalid_password", message }`.
- `409`: `{ error: "email_taken", message }` jika email sudah terdaftar.
- `500`: `{ error: "server_error", message }` jika terjadi kesalahan tak terduga.

### `verify` (`GET`)
Membaca query `?token=...` lalu melakukan redirect `302` ke `redirectPath` dengan salah satu query parameter berikut:
- `?success=verified` — verifikasi berhasil.
- `?error=missing_token` — parameter `token` tidak ada.
- `?error=invalid_token` — token tidak ditemukan, sudah dipakai, atau kedaluwarsa.
- `?error=user_not_found` — user tidak ditemukan saat menandai terverifikasi.
- `?error=server_error` — terjadi kesalahan tak terduga.

### `resend` (`POST`)
Menerima JSON `{ email }`:
- `200`: `{ message: "Jika akun belum terverifikasi, email akan dikirim." }` (jawaban selalu sama untuk mencegah enumerasi email).
- `400`: `{ error: "invalid_request", message }` jika email kosong.

## Schema Prisma

```prisma
model User {
  id            Int       @id @default(autoincrement())
  name          String
  email         String    @unique
  password      String
  emailVerified DateTime?
}

model VerificationToken {
  identifier String
  token      String   @unique
  expires    DateTime

  @@index([identifier])
  @@index([expires])
}
```

## Pembersihan Token Kedaluwarsa

Token kedaluwarsa yang diakses melalui `verify()` akan otomatis dihapus dari penyimpanan. Untuk membersihkan token milik user yang tidak pernah membuka tautan verifikasi (misalnya lewat cron job), gunakan `deleteExpiredTokens` pada `prismaAdapter`:

```js
const adapter = prismaAdapter(prisma);
const deletedCount = await adapter.deleteExpiredTokens(); // opsional: deleteExpiredTokens(new Date())
```

## Catatan

- Proses login tetap harus menolak user yang `emailVerified`-nya kosong.
- Jeda kirim ulang berlaku per email. Tambahkan rate limit per IP di aplikasi.
