import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StorageClient } from '@supabase/storage-js';
import { StorageProvider, UploadResult } from '../storage-provider.interface';

/**
 * Stores media in a Supabase Storage bucket. Uploads go through the service
 * role key, which bypasses RLS, so no storage.objects INSERT policy is
 * needed — only the public SELECT policy on the bucket (see the
 * create_tariro_media_bucket migration) for reads.
 */
@Injectable()
export class SupabaseStorageProvider implements StorageProvider {
  private readonly storage: StorageClient;
  private readonly bucket: string;

  constructor(private readonly configService: ConfigService) {
    const url = this.configService.get<string>('storage.supabase.url')!;
    const serviceRoleKey = this.configService.get<string>('storage.supabase.serviceRoleKey')!;
    this.bucket = this.configService.get<string>('storage.supabase.bucket')!;
    if (!url || !serviceRoleKey) {
      throw new Error('STORAGE_PROVIDER=supabase needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    }
    // Standalone Storage client: supabase-js's createClient() also builds a Realtime
    // client that needs a native WebSocket (Node 22+) and would crash on Node 20.
    this.storage = new StorageClient(`${url.replace(/\/+$/, '')}/storage/v1`, {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    });
  }

  async upload(key: string, buffer: Buffer, contentType: string): Promise<UploadResult> {
    const { error } = await this.storage.from(this.bucket).upload(key, buffer, {
      contentType,
      upsert: false,
    });
    if (error) {
      throw new Error(`Supabase storage upload failed: ${error.message}`);
    }
    const { data } = this.storage.from(this.bucket).getPublicUrl(key);
    return { key, url: data.publicUrl };
  }

  async delete(key: string): Promise<void> {
    const { error } = await this.storage.from(this.bucket).remove([key]);
    if (error) {
      throw new Error(`Supabase storage delete failed: ${error.message}`);
    }
  }
}
