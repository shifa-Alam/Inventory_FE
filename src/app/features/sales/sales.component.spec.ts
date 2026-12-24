import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { testProviders } from '../../testing/test-providers';

import { SalesComponent } from './sales.component';

/** Keyboard event helper — `key` plus whatever modifiers a case needs. */
function key(k: string, mods: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
}

describe('SalesComponent', () => {
  let component: SalesComponent;
  let fixture: ComponentFixture<SalesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SalesComponent],
      providers: testProviders
    })
    .compileComponents();

    fixture = TestBed.createComponent(SalesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  // ── Customer picker: the till cannot be driven by keyboard without this ──
  describe('customer dropdown keyboard navigation', () => {
    beforeEach(() => {
      component.ddResults = [
        { id: 1, name: 'Alpha Store', phone: '01700000001' },
        { id: 2, name: 'Beta Traders', phone: '01700000002' },
        { id: 3, name: 'Gamma Ltd', phone: '01700000003' },
      ];
      component.ddIndex = -1;
      component.ddOpen = true;
    });

    it('ArrowDown walks the list and wraps at the end', () => {
      component.onDdKeyDown(key('ArrowDown'));
      expect(component.ddIndex).toBe(0);
      component.onDdKeyDown(key('ArrowDown'));
      component.onDdKeyDown(key('ArrowDown'));
      expect(component.ddIndex).toBe(2);
      component.onDdKeyDown(key('ArrowDown'));
      expect(component.ddIndex).toBe(0);
    });

    it('ArrowUp from nothing selected wraps to the last row', () => {
      component.onDdKeyDown(key('ArrowUp'));
      expect(component.ddIndex).toBe(2);
    });

    it('Enter picks the highlighted customer', () => {
      component.ddIndex = 1;
      component.onDdKeyDown(key('Enter'));
      expect(component.customer_id).toBe(2);
      expect(component.selectedCustomer.name).toBe('Beta Traders');
      expect(component.ddOpen).toBeFalse();
    });

    it('Enter with nothing highlighted picks nobody', () => {
      component.ddIndex = -1;
      component.onDdKeyDown(key('Enter'));
      expect(component.customer_id).toBe(0);
      expect(component.selectedCustomer).toBeNull();
    });

    it('Escape closes the picker without choosing', () => {
      component.ddIndex = 1;
      component.onDdKeyDown(key('Escape'));
      expect(component.ddOpen).toBeFalse();
      expect(component.customer_id).toBe(0);
    });

    // The barcode-scanner safety rule: a scanner is a fast keyboard ending in
    // Enter, so focus must always come to rest on the search box. If it does
    // not, the next scan types a barcode into whatever field was left focused.
    it('parks focus back on the search box after picking, and after Escape', () => {
      const back = spyOn(component as any, 'focusSearch');
      component.pickCustomer(component.ddResults[0]);
      expect(back).toHaveBeenCalledTimes(1);
      component.closeDropdown();
      expect(back).toHaveBeenCalledTimes(2);
    });

    // Regression: focusing the panel's search input for keyboard use made a
    // mouse click on a row blur that input, which fired the wrap's focusout with
    // a null relatedTarget, which closed the panel via *ngIf before the click
    // landed. Net effect: the mouse could not select a customer at all.
    it('selects a customer by mouse click', () => {
      component.ddOpen = true;
      fixture.detectChanges();

      const rows = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.cust-dd-item');
      expect(rows.length).toBe(3);

      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      rows[1].dispatchEvent(down);
      // The list must swallow the default action; that is what keeps focus in the
      // input and therefore keeps the panel alive long enough to be clicked.
      expect(down.defaultPrevented).toBeTrue();

      rows[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(component.customer_id).toBe(2);
      expect(component.selectedCustomer.name).toBe('Beta Traders');
      expect(component.ddOpen).toBeFalse();
    });

    it('parks focus back on the search box after F8 exact-paid', () => {
      const back = spyOn(component as any, 'focusSearch');
      component.setFullPaid();
      expect(back).toHaveBeenCalled();
    });
  });

  // ── Modifier guard: browser/OS combos must not reach the till ──
  describe('global shortcut modifier guard', () => {
    it('plain F9 submits but Ctrl+F9 does not', () => {
      const submit = spyOn(component, 'submit');
      component.onGlobalKey(key('F9'));
      expect(submit).toHaveBeenCalledTimes(1);
      component.onGlobalKey(key('F9', { ctrlKey: true }));
      expect(submit).toHaveBeenCalledTimes(1);
    });

    it('Alt+F4 does not open the customer picker on its way to closing the window', () => {
      const open = spyOn(component, 'openDropdown');
      component.onGlobalKey(key('F4', { altKey: true }));
      expect(open).not.toHaveBeenCalled();
      component.onGlobalKey(key('F4'));
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('F2 jumps to the product search even while another field has focus', () => {
      // The reason F2 exists: the single-char router stands down whenever a field
      // is focused, so from the discount box there was no keyboard way back.
      const discount = document.createElement('input');
      document.body.appendChild(discount);
      discount.focus();
      expect(document.activeElement).toBe(discount);

      const back = spyOn(component as any, 'focusSearch');
      component.onGlobalKey(key('F2'));
      expect(back).toHaveBeenCalled();

      discount.remove();
    });

    it('Ctrl+F2 is left to the browser', () => {
      const back = spyOn(component as any, 'focusSearch');
      component.onGlobalKey(key('F2', { ctrlKey: true }));
      expect(back).not.toHaveBeenCalled();
    });

    it('a bare letter routes to the search box but Ctrl+letter is left alone', () => {
      const search = component.searchInputRef.nativeElement;
      // ngAfterViewInit already parked focus in the search input, and the router
      // deliberately stands down while any field has focus — blur first so this
      // exercises the "focus is nowhere" path the rule is actually for.
      (document.activeElement as HTMLElement | null)?.blur();
      const focus = spyOn(search, 'focus');

      component.onGlobalKey(key('a'));
      expect(focus).toHaveBeenCalledTimes(1);

      component.onGlobalKey(key('p', { ctrlKey: true }));
      expect(focus).toHaveBeenCalledTimes(1);
    });
  });

  // ── Cashier loop: scan → qty → scan, no mouse ──
  describe('quantity field keys', () => {
    beforeEach(() => {
      component.items = [
        { product_id: 1, product_name: 'A', quantity: 1, rate: 10, stock: 5, unitOptions: [] },
        { product_id: 2, product_name: 'B', quantity: 1, rate: 20, stock: 5, unitOptions: [] },
      ];
      fixture.detectChanges();
    });

    /** The qty boxes actually on screen, in the layout Karma happens to render.
     *  The line list exists twice (desktop table + mobile cards), so the raw
     *  ViewChildren query holds two inputs per line and half are display:none. */
    const onScreenQty = () =>
      component.qtyInputs.toArray().map(r => r.nativeElement).filter(el => el.offsetParent !== null);

    it('exposes exactly one on-screen qty input per line', () => {
      // Guards the duplicate-template trap: if this ever exceeds items.length,
      // both layouts are visible at once and focus movement is ambiguous.
      expect(onScreenQty().length).toBe(2);
      expect(component.qtyInputs.length).toBeGreaterThanOrEqual(2);
    });

    it('Enter returns to the product search box', () => {
      // Spy on focusSearch itself rather than the deferred DOM focus: the real
      // call is inside a setTimeout, so asserting on the element would need
      // fakeAsync and would be testing the timer, not the behaviour.
      const back = spyOn(component as any, 'focusSearch');
      component.onQtyKeyDown(key('Enter'));
      expect(back).toHaveBeenCalled();
    });

    it('Alt+ArrowDown moves focus to the next line', () => {
      const rows = onScreenQty();
      rows[0].focus();
      // Dispatched for real so the handler reads event.target, the way it does
      // in the browser — the whole point of dropping the *ngFor index.
      rows[0].dispatchEvent(key('ArrowDown', { altKey: true }));
      expect(document.activeElement).toBe(rows[1]);
    });

    it('Alt+ArrowUp moves focus to the previous line', () => {
      const rows = onScreenQty();
      rows[1].focus();
      rows[1].dispatchEvent(key('ArrowUp', { altKey: true }));
      expect(document.activeElement).toBe(rows[0]);
    });

    it('Alt+ArrowUp on the first line stays put', () => {
      const rows = onScreenQty();
      rows[0].focus();
      rows[0].dispatchEvent(key('ArrowUp', { altKey: true }));
      expect(document.activeElement).toBe(rows[0]);
    });

    it('Alt+ArrowDown on the last line stays put, never landing in the hidden copy', () => {
      const rows = onScreenQty();
      const last = rows[rows.length - 1];
      last.focus();
      last.dispatchEvent(key('ArrowDown', { altKey: true }));
      expect(document.activeElement).toBe(last);
    });

    it('leaves bare ArrowDown alone so the number input can still step the qty', () => {
      const rows = onScreenQty();
      rows[0].focus();
      rows[0].dispatchEvent(key('ArrowDown'));
      expect(document.activeElement).toBe(rows[0]);
    });
  });

  // ── Fast entry: "snickers" → a quantity on each size, all at once ──
  describe('quantities in the search list', () => {
    let http: HttpTestingController;
    const row = (id: number, name: string, extra: any = {}) =>
      ({ id, name, current_stock: 100, mrp: 0, sale_price: 10, wholesale_price: 0, ...extra });
    const sizes = () => [row(1, 'SNICKERS-11.5GM'), row(2, 'SNICKERS-22G'), row(3, "Snicker's 40g", { last_qty: 24, last_rate: 118 })];
    const enter = (text: string, res: any[]) => {
      component.productSearch = text;
      component.onKeyDown(key('Enter'));
      const req = http.expectOne(r => r.url.includes('/products/search'));
      req.flush(res);
      return req.request.params;
    };
    beforeEach(() => http = TestBed.inject(HttpTestingController));

    it('lists several sizes instead of guessing one', () => {
      enter('snic', sizes());
      expect(component.items.length).toBe(0);
      expect(component.filteredProducts.map(p => p._size)).toEqual(['11.5g', '22g', '40g']);
    });

    it('out-of-stock matches go under everything else, with no quantity box', () => {
      const params = enter('snic', [row(1, 'SNICKERS-11.5GM', { current_stock: 0 }), ...sizes().slice(1)]);
      expect(params.get('in_stock_first')).toBe('true');
      fixture.detectChanges();
      expect(component.filteredProducts.map(p => p.id)).toEqual([2, 3, 1]);
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelectorAll('.dp-qty input').length).toBe(2);
      expect(el.querySelectorAll('.dp-none').length).toBe(1);
      expect(document.activeElement).toBe(el.querySelector('.dp-qty input'));
    });

    it('adds every typed quantity in list order and skips blanks', () => {
      enter('snic', sizes());
      component.filteredProducts[0]._qty = 40;
      component.filteredProducts[2]._qty = 24;
      component.commitPicks();
      expect(component.items.map(i => [i.product_id, i.quantity])).toEqual([[1, 40], [3, 24]]);
      expect(component.filteredProducts.length).toBe(0);
    });

    it('"snic 40 *24" adds 24 of the 40g in one line, and more on repeat', () => {
      const res = [row(3, "Snicker's 40g"), row(4, 'Snickers 140g')];
      expect(enter('snic 40 *24', res).get('q')).toBe('snic 40');
      enter('snic 40 *6', res);
      expect(component.items.map(i => [i.product_id, i.quantity])).toEqual([[3, 30]]);
    });

    it('"snic *24" is ambiguous: nothing is added', () => {
      enter('snic *24', sizes());
      expect(component.items.length).toBe(0);
      expect(component.filteredProducts.length).toBe(3);
    });

    it('a scanned barcode still goes straight to the bill', () => {
      enter('8901234567', [row(9, 'Oreo', { barcode: '8901234567' })]);
      expect(component.items.map(i => i.product_id)).toEqual([9]);
    });

    it('last time is only filled in when asked, and never above stock', () => {
      enter('snic', sizes());
      const p = component.filteredProducts[2];
      expect(p._qty).toBeNull();
      component.useLast(p);
      expect(p._qty).toBe(24);
      p._max = 5;
      component.useLast(p);
      expect(p._qty).toBe(5);
    });

    it('caps at stock', () => {
      enter('snic 40 *500', [row(3, "Snicker's 40g")]);
      expect(component.items[0].quantity).toBe(100);
    });

    it('keeps typed quantities while searching the next product', () => {
      enter('snic', sizes());
      component.filteredProducts[1]._qty = 32;
      enter('oreo', [row(7, 'Oreo 41g'), row(8, 'Oreo 120g')]);
      expect(component.filteredProducts.map(p => p.id)).toEqual([2, 7, 8]);
    });

    it('saving with quantities still in the list adds them and does not save yet', () => {
      component.customer_id = 5;
      enter('snic', sizes());
      component.filteredProducts[1]._qty = 32;
      component.submit();
      expect(component.items.map(i => i.product_id)).toEqual([2]);
      http.expectNone(r => r.method === 'POST');
    });
  });

  describe('multi-pick search list', () => {
    const p = (id: number) => ({ id, name: 'P' + id, current_stock: 10, mrp: 0, sale_price: 50, wholesale_price: 0 });

    it('keeps the other matches open after a pick', () => {
      const a = p(1), b = p(2), c = p(3);
      component.filteredProducts = [a, b, c];
      component.selectProduct(b);
      expect(component.items.length).toBe(1);
      expect(component.filteredProducts.map(x => x.id)).toEqual([1, 3]);
      expect(component.selectedIndex).toBe(1);
    });

    it('closes the list when the last match is picked', () => {
      const a = p(1);
      component.filteredProducts = [a];
      component.selectProduct(a);
      expect(component.filteredProducts.length).toBe(0);
    });

    it('Ctrl+Enter closes the list without adding', () => {
      component.filteredProducts = [p(1), p(2)];
      component.selectedIndex = 0;
      component.onKeyDown(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
      expect(component.filteredProducts.length).toBe(0);
      expect(component.items.length).toBe(0);
    });
  });

  describe('below cost', () => {
    const product = (over: any = {}) => ({
      id: 11, name: 'Mirzapore 200g', current_stock: 40, mrp: 0,
      sale_price: 112, wholesale_price: 0, average_cost: 100, ...over,
    });

    it('flags a rate below average cost', () => {
      component.selectProduct(product());
      component.items[0].rate = 99;
      expect(component.belowCost(component.items[0])).toBeTrue();
    });

    it('scales cost by the unit factor', () => {
      component.selectProduct(product());
      component.items[0].factor = 12;           // e.g. a dozen
      component.items[0].rate = 1100;
      expect(component.lineCost(component.items[0])).toBe(1200);
      expect(component.belowCost(component.items[0])).toBeTrue();
    });

    it('allows a rate equal to cost', () => {
      component.selectProduct(product());
      component.items[0].rate = 100;
      expect(component.belowCost(component.items[0])).toBeFalse();
    });

    it('does not check when cost is hidden or zero', () => {
      component.selectProduct(product({ average_cost: null }));
      component.items[0].rate = 1;
      expect(component.belowCost(component.items[0])).toBeFalse();
    });
  });

  // ── Price tier: wholesale customers get the wholesale price ──
  describe('price tier', () => {
    const product = (over: any = {}) => ({
      id: 10, name: 'Mirzapore 400g', current_stock: 50, mrp: 250,
      sale_price: 220, wholesale_price: 198, ...over,
    });
    const retail = { id: 1, name: 'Walk-in', price_tier: 'RETAIL' };
    const wholesale = { id: 2, name: 'Rahim Store', price_tier: 'WHOLESALE' };

    it('uses the sale price for a retail customer', () => {
      component.pickCustomer(retail);
      component.selectProduct(product());
      expect(component.items[0].rate).toBe(220);
    });

    it('uses the wholesale price for a wholesale customer', () => {
      component.pickCustomer(wholesale);
      component.selectProduct(product());
      expect(component.items[0].rate).toBe(198);
    });

    it('falls back to the sale price when a product has no wholesale price', () => {
      component.pickCustomer(wholesale);
      component.selectProduct(product({ wholesale_price: 0 }));
      expect(component.items[0].rate).toBe(220);
    });

    it('reprices untouched lines when the customer changes', () => {
      component.selectProduct(product());
      expect(component.items[0].rate).toBe(220);
      component.pickCustomer(wholesale);
      expect(component.items[0].rate).toBe(198);
      component.pickCustomer(retail);
      expect(component.items[0].rate).toBe(220);
    });

    it('never overwrites a rate the operator typed', () => {
      component.selectProduct(product());
      component.items[0].rate = 205;
      component.items[0].rateEdited = true;
      component.pickCustomer(wholesale);
      expect(component.items[0].rate).toBe(205);
    });
  });

  // ── "Repeat the previous bill" must never offer a cancelled one ──
  describe('previous bill', () => {
    const answer = (sales: any[]) => {
      const http = TestBed.inject(HttpTestingController);
      component.pickCustomer({ id: 7, name: 'Karim Store', price_tier: 'RETAIL' });
      http.expectOne(r => r.url.endsWith('/sales/') && r.params.get('customer_id') === '7')
        .flush({ data: sales });
    };

    it('offers the newest bill', () => {
      answer([{ id: 3, status: 'Completed' }, { id: 2, status: 'Completed' }]);
      expect(component.lastSale.id).toBe(3);
    });

    it('skips cancelled bills and offers the last good one', () => {
      answer([{ id: 3, status: 'Cancelled' }, { id: 2, status: 'Completed' }]);
      expect(component.lastSale.id).toBe(2);
    });

    it('offers nothing when every bill was cancelled', () => {
      answer([{ id: 3, status: 'Cancelled' }]);
      expect(component.lastSale).toBeNull();
    });
  });
});
