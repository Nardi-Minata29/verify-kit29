import type { SendEmailPayload } from "./index.js";

export interface NodemailerMailOptions {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface NodemailerTransporterLike {
  sendMail(mailOptions: NodemailerMailOptions): unknown;
}

export interface NodemailerSenderOptions {
  transporter: NodemailerTransporterLike;
  from: string;
  appName: string;
}

export function nodemailerSender(
  config: NodemailerSenderOptions
): (payload: SendEmailPayload) => Promise<unknown>;
