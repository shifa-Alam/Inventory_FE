import { friendlyError } from './friendly-error';

describe('friendlyError', () => {
  it('rewrites stock errors in Bangla with the number', () => {
    expect(friendlyError('Insufficient stock. Available: 5.0', 'bn')).toContain('মাত্র 5টি');
    expect(friendlyError('Insufficient stock. Available: 5.0', 'bn')).toContain('পরিমাণ কমান');
  });

  it('leaves English untouched', () => {
    expect(friendlyError('Insufficient stock. Available: 5', 'en')).toBe('Insufficient stock. Available: 5');
  });

  it('passes unknown messages through', () => {
    expect(friendlyError('Some new backend message', 'bn')).toBe('Some new backend message');
  });

  it('maps not-found for any entity', () => {
    expect(friendlyError('Product 12 not found', 'bn')).toContain('রিফ্রেশ');
  });
});
