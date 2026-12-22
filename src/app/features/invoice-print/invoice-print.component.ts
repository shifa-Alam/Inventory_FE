import { Component, OnInit, OnDestroy, ElementRef, ViewChild, Type, DestroyRef, inject } from '@angular/core';
import { waLink } from '../../shared/utils/whatsapp';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule, Location, NgComponentOutlet } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { ConfirmService } from '../../shared/services/confirm.service';
import html2pdf from 'html2pdf.js';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';
import { TenantSettingsService, TenantInvoiceSettings, DEFAULT_INVOICE_SETTINGS } from '../../core/services/tenant-settings.service';
import { PrintLanguageService } from '../../core/services/print-language.service';
import { InvoiceClassicComponent } from './templates/invoice-classic.component';
import { InvoiceCompactComponent } from './templates/invoice-compact.component';
import { InvoiceThermalComponent } from './templates/invoice-thermal.component';
import { TENANT_TEMPLATES } from './templates/tenant-templates';

@Component({
  selector: 'app-invoice-print',
  standalone: true,
  imports: [CommonModule, NgComponentOutlet, TranslatePipe, InvoiceClassicComponent, InvoiceCompactComponent, InvoiceThermalComponent],
  templateUrl: './invoice-print.component.html',
  styleUrls: ['./invoice-print.component.css']
})
export class InvoicePrintComponent implements OnInit, OnDestroy {

  invoice: any = null;
  settings: TenantInvoiceSettings | null = null;
  loading = true;
  /** Bespoke per-tenant template from TENANT_TEMPLATES; null = generic templates. */
  customTemplate: Type<unknown> | null = null;
  @ViewChild('invoiceBox', { static: false }) invoiceBox!: ElementRef;

  private autoPrint = false;
  private autoPrinted = false;
  private destroyRef = inject(DestroyRef);
  /** App UI language before this print view overrode it; restored on leave.
   *  Captured synchronously in the constructor — never from the async
   *  settings response — so a slow request or an early navigation-away can
   *  never leave this null and skip the restore (see ngOnDestroy). */
  private readonly prevLang: string;

  /** "Fix this bill" — offered for a few minutes to whoever made it. */
  private correctUntil = 0;
  correcting = false;
  private router = inject(Router);
  private confirmSvc = inject(ConfirmService);
  private translateSvc = inject(TranslateService);
  get canCorrect(): boolean { return this.correctUntil > Date.now(); }

  async correctBill() {
    if (!this.invoice?.id || this.correcting) return;
    const ok = await this.confirmSvc.open(this.translateSvc.instant('invoice.fix_confirm', { no: this.invoice.invoice_no }),
      { confirmLabel: this.translateSvc.instant('invoice.fix_bill'), danger: true });
    if (!ok) return;
    this.correcting = true;
    this.api.post(`/sales/${this.invoice.id}/correct`, {}).subscribe({
      next: (r: any) => {
        this.correcting = false;
        this.router.navigate(['/billing'], { state: { correctBill: { ...r.bill, from: r.invoice_no } } });
      },
      error: () => { this.correcting = false; this.correctUntil = 0; },
    });
  }

  constructor(
    private location: Location,
    private route: ActivatedRoute,
    private api: ApiService,
    private tenantSettings: TenantSettingsService,
    private printLang: PrintLanguageService,
    translate: TranslateService
  ) {
    this.prevLang = translate.currentLang() ?? 'en';
  }

  ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    this.autoPrint = this.route.snapshot.queryParamMap.get('print') === '1';

    // takeUntilDestroyed: without it, a settings response that arrives after
    // the user has already navigated away would still switch the app's global
    // language on a component that's gone — ngOnDestroy already ran, so
    // nothing would ever restore it, leaving the whole app stuck in the
    // document's print language.
    this.tenantSettings.getSettings().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => {
        this.settings = s;
        // Resolve a bespoke template from the tenant's code (e.g. 'at_01').
        this.customTemplate = (s.code && TENANT_TEMPLATES[s.code]) || null;
        this.applyDocLanguage(s);
        this.maybeAutoPrint();
      },
      error: () => { this.settings = DEFAULT_INVOICE_SETTINGS; this.applyDocLanguage(DEFAULT_INVOICE_SETTINGS); this.maybeAutoPrint(); }
    });

    if (id) {
      this.api.get(`/sales/${id}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (res: any) => {
          this.invoice = res;
          this.correctUntil = (+res.correct_seconds_left || 0) > 0 ? Date.now() + res.correct_seconds_left * 1000 : 0;
          this.loading = false;
          this.maybeAutoPrint();
        },
        error: () => { this.loading = false; }
      });
    } else {
      this.invoice = JSON.parse(localStorage.getItem('invoice') || '{}');
      this.loading = false;
      this.maybeAutoPrint();
    }
  }

  /** Print documents in the tenant's configured language (en/bn/bilingual),
   *  independent of the app UI language; the UI language is restored on leave. */
  private applyDocLanguage(s: TenantInvoiceSettings) {
    this.printLang.applyForView(s.options.print_language);
  }

  ngOnDestroy() {
    this.printLang.restore(this.prevLang);
  }

  /** Auto-print only once, after BOTH the invoice and tenant settings are ready. */
  private maybeAutoPrint() {
    if (!this.autoPrint || this.autoPrinted || !this.invoice || !this.settings) return;
    this.autoPrinted = true;
    // Strip ?print=1 from the address bar right away — otherwise a plain page
    // reload (or hitting back/forward) re-runs this exact flow and pops the
    // print dialog again, long after the sale it belonged to is done.
    this.location.replaceState(window.location.pathname);
    setTimeout(() => window.print(), 1200);
  }

  goBack() { this.location.back(); }

  /** Open WhatsApp with this invoice's summary typed in (the user presses send). */
  shareWhatsApp(): void {
    const inv = this.invoice;
    if (!inv) return;
    const shop = this.settings?.shop_name || '';
    const n = (v: any) => (+v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    const lines = [
      shop ? `*${shop}*` : '',
      `Invoice: ${inv.invoice_no}`,
      `Date: ${new Date(inv.created_at).toLocaleDateString('en-GB')}`,
      inv.customer_name ? `Customer: ${inv.customer_name}` : '',
      '',
      ...(inv.items || []).map((i: any) => `• ${i.product_name} × ${n(i.quantity / (i.factor || 1))} = ৳${n(i.amount)}`),
      '',
      `Total: ৳${n(inv.total_amount)}`,
      `Paid: ৳${n(inv.paid_amount)}`,
      +inv.due_amount > 0 ? `Due: ৳${n(inv.due_amount)}` : '',
      '',
      'Thank you!',
    ].filter((l, k, a) => l !== '' || (a[k - 1] !== '' && k > 0));
    window.open(waLink(inv.customer_phone, lines.join('\n')), '_blank', 'noopener');
  }

  print(): void {
    window.print();
  }

  downloadPDF() {
    const element = this.invoiceBox.nativeElement;
    const thermal = this.settings?.invoice_template === 'thermal';
    const options = {
      margin: thermal ? 2 : 0.5,
      filename: `invoice-${this.invoice.id}.pdf`,
      image: { type: <"jpeg">"jpeg", quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: thermal
        ? { unit: 'mm', format: [80, 297] as [number, number], orientation: 'portrait' as const }
        : { unit: 'in', format: 'a4', orientation: 'portrait' as const }
    };
    html2pdf().from(element).set(options).save();
  }
}
