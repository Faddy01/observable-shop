// Sends traces to Jaeger with OpenTelemetry.
// Loaded before the app (node -r). Does nothing unless OTEL_EXPORTER_OTLP_ENDPOINT is set.
if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  // Only traces: metrics go to Prometheus and logs go to Elasticsearch
  process.env.OTEL_METRICS_EXPORTER = 'none';
  process.env.OTEL_LOGS_EXPORTER = 'none';

  const { NodeSDK } = require('@opentelemetry/sdk-node');
  const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
  const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http');
  const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express');
  const { PgInstrumentation } = require('@opentelemetry/instrumentation-pg');
  const { AmqplibInstrumentation } = require('@opentelemetry/instrumentation-amqplib');

  // Health checks and Prometheus scrapes would only fill Jaeger with noise
  const quiet = ['/health', '/ready', '/metrics'];

  new NodeSDK({
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => quiet.includes(req.url) }),
      // One span per route is enough, not one per middleware
      new ExpressInstrumentation({ ignoreLayersType: ['middleware', 'router'] }),
      new PgInstrumentation(),
      new AmqplibInstrumentation(),
    ],
  }).start();
}
