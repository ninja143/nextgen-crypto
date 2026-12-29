import telemetry from './telemetry';

function handleMetric(metric, onPerfEntry) {
  onPerfEntry(metric);

  // Attach the metric to the active trace so it shows up in Sentry
  const name = metric.name.toLowerCase();
  const span = telemetry.getClient()?.getSpan?.();
  span?.setAttributes?.({ [`webvitals.${name}`]: metric.value, [`webvitals.${name}.unit`]: metric.unit });
}

const reportWebVitals = (onPerfEntry = () => {}) => {
  import('web-vitals').then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
    onCLS((metric) => handleMetric(metric, onPerfEntry));
    onFCP((metric) => handleMetric(metric, onPerfEntry));
    onINP((metric) => handleMetric(metric, onPerfEntry));
    onLCP((metric) => handleMetric(metric, onPerfEntry));
    onTTFB((metric) => handleMetric(metric, onPerfEntry));
  });
};

export default reportWebVitals;
