export type CreateSessionResult = {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
};

export type RotateRefreshTokenResult = CreateSessionResult & {
  userId: string;
};
