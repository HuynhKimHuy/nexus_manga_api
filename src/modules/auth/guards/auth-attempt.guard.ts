import { createHash } from 'node:crypto';
import {
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';

const metadataKey = 'auth-attempt-limit';
type Scope = 'login' | 'register';
export const LimitAuthAttempts = (scope: Scope) =>
  SetMetadata(metadataKey, scope);
const policies = {
  login: {
    attempts: 20,
    windowMs: 15 * 60_000,
    total: 200,
    totalWindowMs: 60_000,
  },
  register: {
    attempts: 5,
    windowMs: 60 * 60_000,
    total: 60,
    totalWindowMs: 60_000,
  },
};
type Bucket = { count: number; expiresAt: number };

// Shared by all requests in one API process. Multi-replica deployments must use
// a shared atomic store (e.g. Redis) or equivalent gateway enforcement.
@Injectable()
export class AuthAttemptGuard implements CanActivate {
  private readonly buckets = new Map<string, Bucket>();
  private nextSweep = 0;
  private readonly capacity = 10_000;

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const scope = this.reflector.getAllAndOverride<Scope>(metadataKey, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!scope) return true;
    const now = Date.now();
    if (now >= this.nextSweep || this.buckets.size >= this.capacity) {
      for (const [key, bucket] of this.buckets) {
        if (bucket.expiresAt <= now) this.buckets.delete(key);
      }
      this.nextSweep = now + 60_000;
    }
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const policy = policies[scope];
    const rawEmail: unknown = (req.body as { email?: unknown } | undefined)
      ?.email;
    const email =
      typeof rawEmail === 'string' && rawEmail.length <= 255
        ? rawEmail.trim().toLowerCase()
        : 'invalid';
    // Never retain passwords, tokens or raw email addresses in limiter state.
    const digest = createHash('sha256').update(email).digest('hex');
    const reject = (expiresAt: number): never => {
      res.setHeader(
        'Retry-After',
        String(Math.max(1, Math.ceil((expiresAt - now) / 1000))),
      );
      throw new HttpException(
        'Too many authentication attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    };
    const consume = (key: string, limit: number, windowMs: number) => {
      let bucket = this.buckets.get(key);
      if (!bucket || bucket.expiresAt <= now) {
        if (!bucket && this.buckets.size >= this.capacity) reject(now + 60_000);
        bucket = { count: 0, expiresAt: now + windowMs };
        this.buckets.set(key, bucket);
      }
      if (bucket.count >= limit) reject(bucket.expiresAt);
      bucket.count++;
    };
    // Total quota bounds work even when an attacker constantly changes emails.
    // Account quota works through the FE proxy without trusting spoofable IP headers.
    consume(`${scope}:total`, policy.total, policy.totalWindowMs);
    consume(`${scope}:${digest}`, policy.attempts, policy.windowMs);
    return true;
  }
}
