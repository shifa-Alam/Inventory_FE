import { PortalComponent } from './portal.component';

describe('PortalComponent looks', () => {
  // Pure helpers: no need to build the whole page.
  const c: PortalComponent = Object.create(PortalComponent.prototype);

  it('reads the size out of a product name', () => {
    expect(c.sizeOf('SNICKERS-11.5GM')).toBe('11.5g');
    expect(c.sizeOf('Oreo Biscuit 41.75g')).toBe('41.75g');
    expect(c.sizeOf('Mirzapore Tea 1 KG')).toBe('1kg');
    expect(c.sizeOf('Coke 250ml Can')).toBe('250ml');
  });

  it('shows no size when the name has none', () => {
    expect(c.sizeOf('KitKat Small')).toBe('');
    expect(c.sizeOf('Vitamin 5 Gummies')).toBe('');
    expect(c.sizeOf('7 Layers Cake')).toBe('');
  });

  it('gives a product the same colour every time', () => {
    expect(c.tint('KitKat Small')).toBe(c.tint('KitKat Small'));
    expect(c.tint('মিনিকেট চাল')).toMatch(/^t[0-5]$/);
  });

  it('maps order status to progress', () => {
    expect(['PENDING', 'CONFIRMED', 'PARTIAL', 'DELIVERED', 'CANCELLED'].map(s => c.stepOf(s))).toEqual([1, 2, 3, 3, 0]);
  });
});
