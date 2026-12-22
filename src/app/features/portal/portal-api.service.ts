import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { skipErrorToast } from '../../core/interceptors/error.interceptor';

/** HTTP for the client order portal. Uses its own cookie session
 *  (portal_token) + its own CSRF header; errors are shown inline by the
 *  portal page, so the global error toast is skipped. */
@Injectable({ providedIn: 'root' })
export class PortalApiService {
  private base = environment.apiUrl + '/portal';
  constructor(private http: HttpClient) {}

  private csrf(): string {
    const m = document.cookie.match(/(?:^|; )portal_csrf=([^;]*)/);
    let v = m ? decodeURIComponent(m[1]) : '';
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    return v;
  }

  get<T = any>(url: string, params: any = {}) {
    const clean: any = {};
    for (const k of Object.keys(params)) if (params[k] !== null && params[k] !== undefined && params[k] !== '') clean[k] = params[k];
    return this.http.get<T>(this.base + url, { params: clean, withCredentials: true, context: skipErrorToast() });
  }

  post<T = any>(url: string, body: any = {}) {
    return this.http.post<T>(this.base + url, body, {
      withCredentials: true, context: skipErrorToast(), headers: { 'X-Portal-CSRF': this.csrf() },
    });
  }
}
