import * as Sentry from '@sentry/nextjs';

const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    tracesSampler({ name, normalizedRequest, inheritOrSampleWith }) {
      // Keep error reporting for server failures without tracing every survey request.
      const survey = /\/api\/csat(?:[/?#]|$)/;
      if (survey.test(normalizedRequest?.url ?? '') || survey.test(name)) return 0;
      return inheritOrSampleWith(1);
    },
    enableLogs: true
  });
}
