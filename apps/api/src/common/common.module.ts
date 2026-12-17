import { Global, Module } from '@nestjs/common';
import { SupabaseAuthService } from '../auth/supabase-auth.service';
import { UsersModule } from '../users/users.module';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { AdminGuard } from './guards/admin.guard';
import { UserOrIpThrottlerGuard } from './guards/user-or-ip-throttler.guard';

/**
 * Global module so JwtAuthGuard/AdminGuard/UserOrIpThrottlerGuard (used via
 * `@UseGuards(...)` or `APP_GUARD` across the app) can resolve their
 * dependencies in every feature module: `@UseGuards(JwtAuthGuard)` instantiates
 * the guard in whichever module the controller lives in, so SupabaseAuthService
 * and UsersService (via UsersModule) must be globally exported, not just the guards.
 */
@Global()
@Module({
  imports: [UsersModule],
  providers: [SupabaseAuthService, JwtAuthGuard, AdminGuard, UserOrIpThrottlerGuard],
  exports: [SupabaseAuthService, UsersModule, JwtAuthGuard, AdminGuard, UserOrIpThrottlerGuard],
})
export class CommonModule {}
