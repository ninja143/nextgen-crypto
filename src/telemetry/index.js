import * as Sentry from '@sentry/react';

// Client crash reporting & browser tracing. Opt-in via env so local
// dev and CI builds stay silent (no network calls without a DSN).
const dsn = process.env.REACT_APP_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    release: process.env.REACT_APP_SENTRY_RELEASE || undefined,
    tracesSampleRate: process.env.REACT_APP_SENTRY_TRACES_SAMPLE_RATE
      ? Number(process.env.REACT_APP_SENTRY_TRACES_SAMPLE_RATE)
      : 0.1,
    integrations: [Sentry.browserTracingIntegration()]
  });
}

export default Sentry;
