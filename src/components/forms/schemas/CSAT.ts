import { z } from 'zod';
import { MAX_TEXT_AREA_LENGTH } from '../../../constants';

export const CSATSchema = z.object({
  // Salesforce Application ID reference
  applicationId: z.string().trim().min(1).max(64),

  // CSAT Token for security
  csatToken: z.string().trim().min(1).max(1024),

  // CSAT Rating (1-5)
  csatRating: z.coerce
    .number({
      required_error: 'Please select a satisfaction rating',
      invalid_type_error: 'Please select a valid rating'
    })
    .int('Rating must be a whole number')
    .min(1, 'Rating must be between 1 and 5')
    .max(5, 'Rating must be between 1 and 5'),

  // CSAT Comments (optional)
  csatComments: z.string().trim().max(MAX_TEXT_AREA_LENGTH).optional()
});

export type CSATData = z.infer<typeof CSATSchema>;
