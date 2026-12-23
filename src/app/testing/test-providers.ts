import { EnvironmentProviders, Provider } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService, TranslateNoOpLoader, TranslateLoader } from '@ngx-translate/core';

// Shared providers for standalone-component unit tests: real HttpClient backed
// by the testing backend (no network), a stub router, no-op animations for
// Material, a translate service with a no-op loader (no i18n HTTP), and the
// service worker switched off, as under `ng serve`.
export const testProviders: Array<Provider | EnvironmentProviders> = [
  provideHttpClient(),
  provideHttpClientTesting(),
  provideRouter([]),
  provideNoopAnimations(),
  provideServiceWorker('ngsw-worker.js', { enabled: false }),
  provideTranslateService({
    loader: { provide: TranslateLoader, useClass: TranslateNoOpLoader },
  }),
];
