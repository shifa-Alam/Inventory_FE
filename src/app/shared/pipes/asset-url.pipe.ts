import { Pipe, PipeTransform } from '@angular/core';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';

/** Uploaded file path (`/uploads/...`) → URL the browser can load. */
@Pipe({ name: 'assetUrl', standalone: true })
export class AssetUrlPipe implements PipeTransform {
  constructor(private settings: TenantSettingsService) {}
  transform(path: string | null | undefined): string | null {
    return this.settings.resolveAssetUrl(path);
  }
}
