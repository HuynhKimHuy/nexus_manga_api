import { Injectable } from '@nestjs/common';
import { argon2id, hash } from 'argon2';

@Injectable()
export class PasswordHashService {
  hash(password: string): Promise<string> {
    return hash(password, { type: argon2id });
  }
}
