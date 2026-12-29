import { SubmissionKey, fileMark, once } from './idempotency';

describe('SubmissionKey', () => {
  it('gives the same key for the same content until reset, and a new one for new content', () => {
    const key = new SubmissionKey();
    const first = key.for({ amount: '12.30' });
    expect(key.for({ amount: '12.30' })).toBe(first);
    expect(key.for({ amount: '12.31' })).not.toBe(first);
    expect(first).toMatch(/^[A-Za-z0-9_.:-]{8,100}$/);
    key.reset();
    expect(key.for({ amount: '12.30' })).not.toBe(first);
  });
});

it('sends the key as a header, and nothing without one', () => {
  expect(once('abc')).toEqual({ headers: { 'Idempotency-Key': 'abc' } });
  expect(once()).toEqual({});
});

it('tells two files apart, which JSON alone does not', () => {
  const file = (name: string) => new File(['x'], name, { lastModified: 1 });
  const key = new SubmissionKey();
  expect(key.for({ file: fileMark(file('a.pdf')) })).toBe(key.for({ file: fileMark(file('a.pdf')) }));
  expect(key.for({ file: fileMark(file('a.pdf')) })).not.toBe(key.for({ file: fileMark(file('b.pdf')) }));
  expect(fileMark(null)).toBeNull();
});
