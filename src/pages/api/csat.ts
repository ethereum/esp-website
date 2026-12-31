import type { NextApiRequest, NextApiResponse } from 'next';

import { CSATSchema } from '../../components/forms/schemas/CSAT';
import { updateSalesforceRecord, verifyCSATToken } from '../../lib/sf';

export const config = { api: { bodyParser: { sizeLimit: '32kb' } } };

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Validate fields against the schema
  const result = CSATSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ error: 'Validation failed' });
  }

  try {
    // Verify JWT token
    const decoded = verifyCSATToken(result.data.csatToken);

    if (!decoded || decoded.applicationId !== result.data.applicationId) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    // Update the Application record with CSAT fields
    const updateData = {
      Application_CSAT_Rating__c: result.data.csatRating,
      Application_CSAT_Comments__c: result.data.csatComments || ''
    };

    await updateSalesforceRecord('Application__c', result.data.applicationId, updateData);

    res.status(200).json({
      success: true,
      message: 'Thank you for your feedback!'
    });
  } catch (error) {
    console.error('Error submitting CSAT feedback:', error);
    res.status(500).json({ error: 'Failed to submit feedback' });
  }
};

export default handler;
