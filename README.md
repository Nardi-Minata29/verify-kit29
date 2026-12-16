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

```js
import { verifier } from "@/service/verifier";
export const POST = verifier.register; // register
export const GET = verifier.verify;    // verify
export const POST = verifier.resend;   // resend
```

## Schema Prisma

Model `User` (name, email unik, password, emailVerified) dan `VerificationToken` (identifier, token unik, expires).

## Catatan

- Proses login tetap harus menolak user yang `emailVerified`-nya kosong.
- Jeda kirim ulang berlaku per email. Tambahkan rate limit per IP di aplikasi.
