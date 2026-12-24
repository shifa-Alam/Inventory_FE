import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { testProviders } from '../../testing/test-providers';

import { PurchaseComponent } from './purchase.component';

describe('PurchaseComponent', () => {
  let component: PurchaseComponent;
  let fixture: ComponentFixture<PurchaseComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PurchaseComponent],
      providers: testProviders
    })
    .compileComponents();

    fixture = TestBed.createComponent(PurchaseComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('recomputes the line + grand total when the scanner increments an existing item', () => {
    // A line already on the sheet at qty 1 (total 12).
    component.items = [{ product_id: 1, product_name: 'Widget', quantity: 1, rate: 12, total: 12 }];

    // Scanning the same product again increments quantity...
    (component as any).addOrIncrement({ id: 1, name: 'Widget' });

    const line = component.items[0];
    expect(line.quantity).toBe(2);
    expect(line.total).toBe(24);           // ...and the line total must follow
    expect(component.getTotal()).toBe(24); // ...so the grand total stays correct
  });

  describe('quantities in the search list', () => {
    let http: HttpTestingController;
    const row = (id: number, name: string, extra: any = {}) =>
      ({ id, name, current_stock: 5, sale_price: 20, last_purchase_price: 10, ...extra });
    const sizes = () => [row(1, 'SNICKERS-11.5GM', { current_stock: 0, last_qty: 48 }), row(2, 'SNICKERS-22G'), row(3, "Snicker's 40g")];
    const enter = (text: string, res: any[]) => {
      component.productSearch = text;
      component.onKeyDown(new KeyboardEvent('keydown', { key: 'Enter' }));
      const req = http.expectOne(r => r.url.includes('/products/search'));
      req.flush(res);
      return req.request.params;
    };
    const lines = () => component.items.map(i => [i.product_id, i.quantity, i.total]);
    beforeEach(() => http = TestBed.inject(HttpTestingController));

    it('lists the sizes with out-of-stock ones in place, and focuses the first box', () => {
      expect(enter('snic', sizes()).get('last_purchase')).toBe('true');
      expect(component.filteredProducts.map(p => p._size)).toEqual(['11.5g', '22g', '40g']);
      expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.dp-qty input'));
    });

    it('adds every typed quantity in list order, more than is in stock', () => {
      enter('snic', sizes());
      component.useLast(component.filteredProducts[0]);
      component.filteredProducts[2]._qty = 24;
      component.commitPicks();
      expect(lines()).toEqual([[1, 48, 480], [3, 24, 240]]);
      expect(component.filteredProducts.length).toBe(0);
    });

    it('"snic 40 *24" adds 24 of the 40g, and more on repeat', () => {
      const res = [row(3, "Snicker's 40g"), row(4, 'Snickers 140g')];
      expect(enter('snic 40 *24', res).get('q')).toBe('snic 40');
      enter('snic 40 *6', res);
      expect(lines()).toEqual([[3, 30, 300]]);
    });

    it('a scanned barcode goes straight to the sheet', () => {
      enter('8901234567', [row(9, 'Oreo', { barcode: '8901234567' })]);
      expect(lines()).toEqual([[9, 1, 10]]);
    });

    it('prices a carton at the base price times its size, until a total is typed', () => {
      component.unitsMap = { 1: 'pcs', 2: 'ctn' };
      enter('oreo *2', [row(9, 'Oreo', { base_unit_id: 1, purchase_unit_id: 2, units: [{ unit_id: 2, factor: 12 }] })]);
      const line = component.items[0];
      expect([line.unit_id, line.rate, line.total]).toEqual([2, 120, 240]);
      line.unit_id = 1;
      component.onLineUnitChange(line);
      expect([line.rate, line.total]).toEqual([10, 20]);
      line.total = 30;
      component.onTotalChange(line);
      line.unit_id = 2;
      component.onLineUnitChange(line);
      expect([line.rate, line.total]).toEqual([15, 30]);
    });

    it('saving with quantities still in the list adds them and does not save yet', () => {
      component.supplier_id = 5;
      enter('snic', sizes());
      component.filteredProducts[1]._qty = 32;
      component.save();
      expect(lines()).toEqual([[2, 32, 320]]);
      http.expectNone(r => r.method === 'POST');
    });
  });

  describe('cost changed → sale price', () => {
    const add = (extra: any = {}) => {
      (component as any).addOrIncrement({ id: 1, name: 'SNICKERS-22G', last_purchase_price: 30, sale_price: 35, ...extra });
      return component.items[0];
    };
    const cost = (item: any, rate: number) => { item.rate = rate; component.onRateChange(item); };
    const payload = () => {
      component.supplier_id = 5;
      component.save();
      return TestBed.inject(HttpTestingController).expectOne(r => r.method === 'POST').request.body;
    };

    it('says nothing while the cost is the same', () => {
      const item = add();
      expect(component.showSale(item)).toBeFalse();
      item.quantity = 3; item.total = 90;
      component.onTotalChange(item);
      expect(component.showSale(item)).toBeFalse();
    });

    it('30 → 40 suggests 47, but keeps 35 unless it is picked', () => {
      const item = add();
      item.quantity = 24;
      cost(item, 40);
      expect(item.total).toBe(960);
      expect([component.costChange(item), component.suggestedSale(item), component.profit(item)]).toEqual([10, 47, -5]);
      expect(component.saleChanges).toBe(0);
      expect(payload().items[0].new_sale_price).toBeNull();
    });

    it('saves the picked price, and it follows a corrected cost', () => {
      const item = add();
      cost(item, 40);
      component.pickSale(item, true);
      expect([component.newSale(item), component.profit(item)]).toEqual([47, 7]);
      cost(item, 36);
      expect(component.newSale(item)).toBe(42);
      expect(payload().items[0].new_sale_price).toBe(42);
    });

    it('back to the old cost → the sale price is left alone', () => {
      const item = add();
      cost(item, 40);
      component.pickSale(item, true);
      cost(item, 30);
      expect(component.newSale(item)).toBeNull();
      expect(component.showSale(item)).toBeFalse();
    });

    it('a price typed by hand wins and stays', () => {
      const item = add();
      cost(item, 40);
      item.other_sale = 45;
      cost(item, 41);
      expect([component.newSale(item), component.saleChanges]).toEqual([45, 1]);
    });

    it('compares per piece when bought by the carton', () => {
      component.unitsMap = { 1: 'pcs', 2: 'ctn' };
      const item = add({ base_unit_id: 1, purchase_unit_id: 2, units: [{ unit_id: 2, factor: 24 }] });
      expect(component.costChange(item)).toBe(0);
      cost(item, 960);
      expect([component.costChange(item), component.suggestedSale(item)]).toEqual([10, 47]);
    });

    it('asks on a first purchase, with nothing to suggest', () => {
      const item = add({ last_purchase_price: 0, average_cost: 0 });
      cost(item, 30);
      expect(component.showSale(item)).toBeTrue();
      expect(component.suggestedSale(item)).toBeNull();
    });

    it('shows the choices on screen and marks the picked one', () => {
      cost(add(), 40);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      (el.querySelector('.sp-row .sp-new') as HTMLElement).click();
      fixture.detectChanges();
      expect(el.querySelector('.sp-row .sp-new')!.getAttribute('aria-pressed')).toBe('true');
      expect(el.querySelector('.sp-count')).toBeTruthy();
    });
  });
});
