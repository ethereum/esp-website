import type { NextApiRequest, NextApiResponse } from 'next';
import { AGRMailingSchema } from '../../components/AGRMailingForm';

const LISTMONK_API_URL = 'https://listmonk.ethereum.org';
const LISTMONK_LIST_ID = 5;

// Bound repeated diagnostics per server instance. Never log addresses or upstream bodies.
const lastWarning = new Map<string, number>();
function reportFailure(reason: string, status?: number) {
  const now = Date.now();
  if (now - (lastWarning.get(reason) ?? 0) >= 60_000) {
    lastWarning.set(reason, now);
    console.warn('AGR mailing request failed', { reason, status });
  }
  return false;
}

// For existing contacts, let Listmonk send the opt-in without reading or editing
// subscriber records. The public API uses a list UUID, never a subscriber UUID.
async function requestOptIn(email: string, authorization: string) {
  const response = await fetch(`${LISTMONK_API_URL}/api/lists/${LISTMONK_LIST_ID}`, {
    headers: { Authorization: authorization },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) return reportFailure('list_lookup', response.status);
  const { data: list } = await response.json();
  if (
    list?.id !== LISTMONK_LIST_ID ||
    !list.uuid ||
    list.type !== 'public' ||
    list.optin !== 'double' ||
    (list.status && list.status !== 'active')
  ) {
    return reportFailure('list_configuration');
  }

  const subscription = await fetch(`${LISTMONK_API_URL}/api/public/subscription`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, list_uuids: [list.uuid] }),
    signal: AbortSignal.timeout(8000)
  });
  // An existing member may have no pending opt-in.
  if (!subscription.ok) return reportFailure('public_subscription', subscription.status);
  return (
    typeof (await subscription.json()).data?.has_optin === 'boolean' ||
    reportFailure('invalid_confirmation_response')
  );
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const result = AGRMailingSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ message: 'Invalid input' });
  }

  const { LISTMONK_API_USERNAME, LISTMONK_API_ACCESS_TOKEN } = process.env;
  if (!LISTMONK_API_USERNAME || !LISTMONK_API_ACCESS_TOKEN) {
    reportFailure('missing_credentials');
    return res.status(503).json({ message: 'Mailing list unavailable' });
  }

  const { email, name, university } = result.data;
  const authorization = `token ${LISTMONK_API_USERNAME}:${LISTMONK_API_ACCESS_TOKEN}`;
  try {
    // Creation already includes the AGR list and preserves the optional form fields.
    const response = await fetch(`${LISTMONK_API_URL}/api/subscribers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify({
        email,
        name,
        status: 'enabled',
        lists: [LISTMONK_LIST_ID],
        preconfirm_subscriptions: false,
        attribs: { university }
      }),
      signal: AbortSignal.timeout(8000)
    });

    if (response.ok) {
      const lists = (await response.json()).data?.lists;
      if (Array.isArray(lists) && lists.some(list => list?.id === LISTMONK_LIST_ID)) {
        return res.status(200).json({ message: 'Subscription request received' });
      }
      reportFailure('missing_membership', response.status);
    } else if (response.status === 409) {
      if (await requestOptIn(email, authorization)) {
        return res.status(200).json({ message: 'Subscription request received' });
      }
    } else {
      reportFailure('create_contact', response.status);
    }
  } catch (error) {
    reportFailure(
      error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'request_failed'
    );
  }
  return res.status(502).json({ message: 'Error adding contact' });
}
