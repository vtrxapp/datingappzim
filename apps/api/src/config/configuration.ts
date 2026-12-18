export interface AppConfig {
  nodeEnv: string;
  corsOrigin: string;
  supabase: {
    url: string;
    publishableKey: string;
  };
  sms: {
    provider: 'mock' | 'africastalking';
    africastalking: {
      sandbox: boolean;
      username: string;
      apiKey: string;
      senderId: string;
    };
  };
  storage: {
    provider: 'local' | 'r2' | 'supabase';
    r2: {
      accountId: string;
      accessKeyId: string;
      secretAccessKey: string;
      bucket: string;
      publicBaseUrl: string;
    };
    supabase: {
      url: string;
      serviceRoleKey: string;
      bucket: string;
    };
  };
  payment: {
    provider: 'mock';
  };
  adminBootstrapPhone: string | null;
}

export default (): AppConfig => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  // Supabase Auth is the identity provider; the API only needs the project URL
  // and its publishable (public) key to verify session tokens.
  supabase: {
    url: process.env.SUPABASE_URL ?? '',
    publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '',
  },
  sms: {
    provider: (process.env.SMS_PROVIDER as 'mock' | 'africastalking') ?? 'mock',
    africastalking: {
      sandbox: (process.env.AT_SANDBOX ?? 'true') !== 'false',
      username: process.env.AT_USERNAME ?? '',
      apiKey: process.env.AT_API_KEY ?? '',
      senderId: process.env.AT_SENDER_ID ?? '',
    },
  },
  storage: {
    provider: (process.env.STORAGE_PROVIDER as 'local' | 'r2' | 'supabase') ?? 'local',
    r2: {
      accountId: process.env.R2_ACCOUNT_ID ?? '',
      accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '',
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '',
      bucket: process.env.R2_BUCKET ?? 'tariro-media',
      publicBaseUrl: process.env.R2_PUBLIC_BASE_URL ?? '',
    },
    supabase: {
      url: process.env.SUPABASE_URL ?? '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
      bucket: process.env.SUPABASE_STORAGE_BUCKET ?? 'tariro-media',
    },
  },
  payment: {
    provider: 'mock',
  },
  adminBootstrapPhone: process.env.ADMIN_BOOTSTRAP_PHONE || null,
});
