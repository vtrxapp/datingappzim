import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';

/** SupabaseAuthService and UsersService come from the global CommonModule. */
@Module({
  controllers: [AuthController],
})
export class AuthModule {}
