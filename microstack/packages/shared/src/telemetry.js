import { logs, SeverityNumber } from '@opentelemetry/api-logs';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs';
import { metrics } from '@opentelemetry/api';
import { sdk } from './instrumentation.js';

export async function startTelemetry(serviceName) {
  const loggerProvider = new LoggerProvider({
    resource: resourceFromAttributes({ 'service.name': serviceName }),
    processors: [new BatchLogRecordProcessor(new OTLPLogExporter({
      url: `${process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://otel-lgtm:4318'}/v1/logs`,
    }))],
  });
  logs.setGlobalLoggerProvider(loggerProvider);

  const logger = logs.getLogger(serviceName);
  const requestCounter = metrics.getMeter(serviceName).createCounter('http.server.requests', {
    description: 'Number of completed HTTP requests',
  });
  return {
    info(message, attributes = {}) {
      console.log(JSON.stringify({ level: 'info', service: serviceName, message, ...attributes }));
      logger.emit({ body: message, severityNumber: SeverityNumber.INFO, attributes });
    },
    error(message, attributes = {}) {
      console.error(JSON.stringify({ level: 'error', service: serviceName, message, ...attributes }));
      logger.emit({ body: message, severityNumber: SeverityNumber.ERROR, attributes });
    },
    requestCounter,
    async shutdown() {
      await Promise.all([loggerProvider.shutdown(), sdk.shutdown()]);
    },
  };
}

export function requestLogging(telemetry) {
  return (request, response, next) => {
    const started = Date.now();
    response.once('finish', () => {
      const attributes = {
        method: request.method,
        route: request.route?.path || request.path,
        status_code: response.statusCode,
        duration_ms: Date.now() - started,
      };
      telemetry.requestCounter.add(1, {
        method: attributes.method,
        status_code: attributes.status_code,
      });
      telemetry.info('HTTP request completed', attributes);
    });
    next();
  };
}
