import type { EmailVerificationAdapter } from "./index.js";

export interface PrismaVerificationAdapter extends EmailVerificationAdapter {
  deleteExpiredTokens(now?: Date): Promise<number>;
}

export interface PrismaClientLike {
  user: {
    findUnique(args: { where: { email: string } }): Promise<any>;
    create(args: { data: { name: string; email: string; password: string } }): Promise<any>;
    updateMany(args: { where: { email: string }; data: { emailVerified: Date } }): Promise<{ count: number }>;
  };
  verificationToken: {
    findUnique(args: { where: { token: string } }): Promise<any>;
    findFirst(args: { where: { identifier: string }; orderBy: { expires: "desc" | "asc" } }): Promise<any>;
    create(args: { data: { identifier: string; token: string; expires: Date } }): any;
    deleteMany(args: { where: Record<string, any> }): any;
  };
  $transaction(operations: any[]): Promise<any>;
}

export function prismaAdapter(prisma: PrismaClientLike): PrismaVerificationAdapter;
