const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

export function prismaAdapter(prisma) {
  if (!isObject(prisma) || !isObject(prisma.user) || !isObject(prisma.verificationToken) || typeof prisma.$transaction !== "function") {
    throw new Error("verify-kit: instance prisma tidak valid");
  }

  return {
    findUserByEmail: (email) => prisma.user.findUnique({ where: { email } }),
    async createUser(data) {
      try {
        await prisma.user.create({ data });
        return true;
      } catch (error) {
        if (error?.code === "P2002") return false; // email sudah ada
        throw error;
      }
    },
    async markVerified(email) {
      const { count } = await prisma.user.updateMany({
        where: { email },
        data: { emailVerified: new Date() },
      });
      return count > 0;
    },
    replaceToken: (identifier, token, expires) =>
      prisma.$transaction([
        prisma.verificationToken.deleteMany({ where: { identifier } }),
        prisma.verificationToken.create({ data: { identifier, token, expires } }),
      ]),
    findToken: (token) => prisma.verificationToken.findUnique({ where: { token } }),
    findTokenByEmail: (identifier) =>
      prisma.verificationToken.findFirst({
        where: { identifier },
        orderBy: { expires: "desc" },
      }),
    async consumeToken(token) {
      const { count } = await prisma.verificationToken.deleteMany({ where: { token } });
      return count === 1;
    },
    async deleteExpiredTokens(now = new Date()) {
      if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
        throw new Error("verify-kit: now harus berupa Date yang valid");
      }
      const { count } = await prisma.verificationToken.deleteMany({
        where: { expires: { lt: now } },
      });
      return count;
    },
  };
}
