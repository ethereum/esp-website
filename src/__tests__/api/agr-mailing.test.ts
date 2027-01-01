import type { NextApiRequest, NextApiResponse } from 'next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../../pages/api/agr-mailing';

const contact = { email: "o'neill+agr@example.org", name: 'Pat', university: 'Example College' };
const api = 'https://listmonk.ethereum.org';
const list = { id: 5, uuid: 'agr', type: 'public', optin: 'double' };

async function submit(body = contact) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({ method: 'POST', body } as NextApiRequest, res as unknown as NextApiResponse);
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
}

describe('AGR subscriptions', () => {
  const request = vi.fn<typeof fetch>();
  beforeEach(() => {
    request.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', request);
    vi.stubEnv('LISTMONK_API_USERNAME', 'test');
    vi.stubEnv('LISTMONK_API_ACCESS_TOKEN', 'local');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('creates a contact with list membership and never looks up the subscriber', async () => {
    request.mockResolvedValueOnce(Response.json({ data: { uuid: 'private', lists: [list] } }));
    const result = await submit();
    expect(result).toEqual({ status: 200, body: { message: 'Subscription request received' } });
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0];
    expect(url).toBe(api + '/api/subscribers');
    expect(options?.method).toBe('POST');
    expect(JSON.parse(String(options?.body))).toEqual({
      email: contact.email,
      name: contact.name,
      attribs: { university: contact.university },
      status: 'enabled',
      lists: [5],
      preconfirm_subscriptions: false
    });
  });

  it.each([true, false])('handles an existing contact with has_optin=%s', async has_optin => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ data: list }))
      .mockResolvedValueOnce(Response.json({ data: { has_optin } }));
    expect(await submit()).toEqual({
      status: 200,
      body: { message: 'Subscription request received' }
    });
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      api + '/api/subscribers',
      api + '/api/lists/5',
      api + '/api/public/subscription'
    ]);
    const options = request.mock.calls[2][1];
    expect(options?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(options?.body))).toEqual({
      email: contact.email,
      list_uuids: ['agr']
    });
  });

  it('does not report success when Listmonk omits the requested membership', async () => {
    request.mockResolvedValueOnce(Response.json({ data: { lists: [] } }));
    expect((await submit()).status).toBe(502);
    expect(request).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith('AGR mailing request failed', {
      reason: 'missing_membership',
      status: 200
    });
  });

  it('reports a disabled public API without leaking the address or error body', async () => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ data: list }))
      .mockResolvedValueOnce(new Response(contact.email, { status: 403 }));
    expect((await submit()).status).toBe(502);
    expect(console.warn).toHaveBeenCalledWith('AGR mailing request failed', {
      reason: 'public_subscription',
      status: 403
    });
  });

  it('bounds repeated timeout warnings and does not retry creation', async () => {
    request.mockRejectedValue(new DOMException(contact.email, 'TimeoutError'));
    expect((await submit()).status).toBe(502);
    expect((await submit()).status).toBe(502);
    expect(request).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith('AGR mailing request failed', {
      reason: 'timeout',
      status: undefined
    });
  });

  it('does not bypass a permissions error', async () => {
    request.mockResolvedValueOnce(new Response('upstream error', { status: 403 }));
    expect(await submit()).toEqual({ status: 502, body: { message: 'Error adding contact' } });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not preconfirm an existing address', async () => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ data: { ...list, optin: 'single' } }));
    expect((await submit()).status).toBe(502);
    expect(request).toHaveBeenCalledTimes(2);
  });
});
