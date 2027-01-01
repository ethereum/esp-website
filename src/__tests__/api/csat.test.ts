import type { NextApiRequest, NextApiResponse } from 'next';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const update = vi.hoisted(() => vi.fn());
vi.mock('../../lib/sf', async importOriginal => ({
  ...(await importOriginal<typeof import('../../lib/sf')>()),
  updateSalesforceRecord: update
}));

const applicationId = 'application-1';
const feedback = { applicationId, csatRating: 4, csatComments: ' Thank you ' };

async function submit(body: unknown) {
  const { default: handler } = await import('../../pages/api/csat');
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({ method: 'POST', body } as NextApiRequest, res as unknown as NextApiResponse);
  return res.status.mock.calls[0][0];
}

describe('CSAT feedback', () => {
  beforeEach(() => {
    vi.stubEnv('CSAT_JWT_SECRET', randomBytes(32).toString('hex'));
    vi.resetModules();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    update.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('accepts a fresh survey and only sends the rating and comments to Salesforce', async () => {
    const { generateCSATToken } = await import('../../lib/sf');
    const csatToken = generateCSATToken(applicationId);
    expect(await submit({ ...feedback, csatToken })).toBe(200);
    expect(update).toHaveBeenCalledExactlyOnceWith('Application__c', applicationId, {
      Application_CSAT_Rating__c: 4,
      Application_CSAT_Comments__c: 'Thank you'
    });
  });

  it('rejects surveys signed before a key replacement', async () => {
    const { default: jwt } = await import('jsonwebtoken');
    const oldKey = randomBytes(32).toString('hex');
    const csatToken = jwt.sign({ applicationId }, oldKey, { expiresIn: '7d' });
    expect(await submit({ ...feedback, csatToken })).toBe(401);
    expect(update).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('rejects mismatched and expired surveys quietly', async () => {
    const { generateCSATToken } = await import('../../lib/sf');
    vi.useFakeTimers();
    const csatToken = generateCSATToken(applicationId);
    expect(await submit({ ...feedback, csatToken, applicationId: 'other' })).toBe(401);
    vi.setSystemTime(Date.now() + 7 * 86400 * 1000);
    expect(await submit({ ...feedback, csatToken })).toBe(401);
    expect(update).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('treats JSON decoding failures during verification as invalid tokens', async () => {
    const { default: jwt } = await import('jsonwebtoken');
    const verify = vi.spyOn(jwt, 'verify').mockImplementationOnce(() => {
      throw new SyntaxError('Invalid JSON');
    });
    expect(await submit({ ...feedback, csatToken: 'invalid' })).toBe(401);
    expect(verify).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('rejects malformed input without reporting errors or writing to Salesforce', async () => {
    expect(await submit(null)).toBe(400);
    expect(await submit({ ...feedback, csatToken: 'invalid' })).toBe(401);
    expect(await submit({ ...feedback, csatToken: 'a'.repeat(1025) })).toBe(400);
    expect(update).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});
