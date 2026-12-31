import { expect, it, vi } from 'vitest';

const init = vi.hoisted(() => vi.fn());
vi.mock('@sentry/nextjs', () => ({ init }));

it('omits CSAT traces while preserving sampling on other routes', async () => {
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'test');
  try {
    await import('../../sentry.server.config');
    const { tracesSampler } = init.mock.calls[0][0];
    const inheritOrSampleWith = vi.fn(() => 1);
    expect(tracesSampler({ name: 'POST /api/csat', inheritOrSampleWith })).toBe(0);
    expect(
      tracesSampler({
        name: 'POST',
        normalizedRequest: { url: 'https://example.org/api/csat?form=1' },
        inheritOrSampleWith
      })
    ).toBe(0);
    expect(inheritOrSampleWith).not.toHaveBeenCalled();
    expect(tracesSampler({ name: 'POST /api/rfp', inheritOrSampleWith })).toBe(1);
  } finally {
    vi.unstubAllEnvs();
  }
});
