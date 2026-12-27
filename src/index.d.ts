export interface VerificationTokenRecord {
  identifier: string;
  expires: Date | number | string;
}

export interface UserRecord {
  email: string;
  emailVerified?: Date | string | number | boolean | null;
  [key: string]: unknown;
}

export interface CreateUserData {
  name: string;
  email: string;
  password: string;
}

export interface EmailVerificationAdapter {
  findUserByEmail(email: string): Promise<UserRecord | null | undefined>;
  createUser(data: CreateUserData): Promise<boolean>;
  markVerified(email: string): Promise<boolean>;
  replaceToken(identifier: string, token: string, expires: Date): Promise<unknown>;
  findToken(token: string): Promise<VerificationTokenRecord | null | undefined>;
  findTokenByEmail(email: string): Promise<VerificationTokenRecord | null | undefined>;
  consumeToken(token: string): Promise<boolean>;
}

export interface SendEmailPayload {
  to: string;
  url: string;
}

export type SendEmailFn = (payload: SendEmailPayload) => Promise<unknown> | unknown;

export interface EmailVerificationOptions {
  adapter: EmailVerificationAdapter;
  sendEmail: SendEmailFn;
  baseUrl: string;
  verifyPath?: string;
  redirectPath?: string;
  expiresInMs?: number;
  resendCooldownMs?: number;
  minPasswordLength?: number;
}

export interface EmailVerificationHandlers {
  register: (request: Request) => Promise<Response>;
  verify: (request: Request) => Promise<Response>;
  resend: (request: Request) => Promise<Response>;
}

export function createEmailVerification(
  config: EmailVerificationOptions
): EmailVerificationHandlers;
