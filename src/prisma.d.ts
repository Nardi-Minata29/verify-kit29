import type {
  CreateUserData,
  EmailVerificationAdapter,
  UserRecord,
  VerificationTokenRecord,
} from "./index.js";

export interface PrismaVerificationAdapter extends EmailVerificationAdapter {
  deleteExpiredTokens(now?: Date): Promise<number>;
}

export interface PrismaVerificationTokenWhere {
  identifier?: string;
  token?: string;
  expires?: { lt: Date };
}

export interface PrismaClientLike {
  user: {
    findUnique(args: { where: { email: string } }): Promise<UserRecord | null>;
    create(args: { data: CreateUserData }): Promise<unknown>;
    updateMany(args: {
      where: { email: string };
      data: { emailVerified: Date };
    }): Promise<{ count: number }>;
  };
  verificationToken: {
    findUnique(args: {
      where: { token: string };
    }): Promise<VerificationTokenRecord | null>;
    findFirst(args: {
      where: { identifier: string };
      orderBy: { expires: "desc" };
    }): Promise<VerificationTokenRecord | null>;
    create(args: {
      data: { identifier: string; token: string; expires: Date };
    }): Promise<unknown>;
    deleteMany(args: {
      where: PrismaVerificationTokenWhere;
    }): Promise<{ count: number }>;
  };
  // Using any[] so Prisma's overloaded $transaction([PrismaPromise, ...]) remains assignable
  $transaction(operations: any[]): Promise<unknown>;
}

export function prismaAdapter(prisma: PrismaClientLike): PrismaVerificationAdapter;
