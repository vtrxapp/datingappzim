-- Links each User to its Supabase Auth identity (auth.users.id). Nullable so
-- existing users keep working: they are linked by phone on their next sign-in.
ALTER TABLE "User" ADD COLUMN "authUserId" UUID;

CREATE UNIQUE INDEX "User_authUserId_key" ON "User"("authUserId");
