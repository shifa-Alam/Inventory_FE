import { PortalComponent } from './portal.component';

describe('PortalComponent looks', () => {
  // Pure helpers: no need to build the whole page.
  const c: PortalComponent = Object.create(PortalComponent.prototype);

  const p = (id: number, group: string, size: string | null, name = group + (size || '')) =>
    ({ id, group, size, name, title: group.toUpperCase(), image_url: null });

  it('puts all sizes of a product in one tile and keeps others apart', () => {
    const t = c.toTiles([p(1, 'snickers', '22g'), p(2, 'kitkat', null, 'KitKat Small'), p(3, 'snickers', '40g'), p(3, 'snickers', '40g')]);
    expect(t.map(x => x.items.map(i => i.id))).toEqual([[1, 3], [2]]);
    expect(t.map(x => x.title)).toEqual(['SNICKERS', 'KitKat Small']);
  });

  it('labels a size by its full name when the size alone is not enough', () => {
    const [t] = c.toTiles([p(1, 'oreo', null, 'Oreo Biscuit'), p(2, 'oreo', '40g', 'Oreo 40g'), p(3, 'oreo', '40g', 'OREO-40GM'), p(4, 'oreo', '80g')]);
    expect(t.items.map(i => c.sizeLabel(t, i))).toEqual(['Oreo Biscuit', 'Oreo 40g', 'OREO-40GM', '80g']);
  });

  it('gives a product the same colour every time', () => {
    expect(c.tint('KitKat Small')).toBe(c.tint('KitKat Small'));
    expect(c.tint('মিনিকেট চাল')).toMatch(/^t[0-5]$/);
  });

  it('maps order status to progress', () => {
    expect(['PENDING', 'CONFIRMED', 'PARTIAL', 'DELIVERED', 'CANCELLED'].map(s => c.stepOf(s))).toEqual([1, 2, 3, 3, 0]);
  });
});
