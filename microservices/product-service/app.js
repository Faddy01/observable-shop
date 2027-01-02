require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const winston = require('winston');
const { trace } = require('@opentelemetry/api');
const prometheus = require('prom-client');
const { swaggerUi, specs } = require('./swagger');

// Import routes
const productRoutes = require('./routes/products');

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 3001;
const NODE_ENV = process.env.NODE_ENV || 'production';

// ==================
// LOGGER SETUP
// ==================
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'product-service' },
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(info => 
          `${info.timestamp} [${info.level}]: ${info.message}`
        )
      )
    }),
    new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
    new winston.transports.File({ filename: 'logs/combined.log' })
  ]
});

app.locals.logger = logger;

// ==================
// PROMETHEUS METRICS
// ==================
const register = new prometheus.Registry();

// Default metrics
prometheus.collectDefaultMetrics({ register });

// Custom metrics
const httpRequestDuration = new prometheus.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

const httpRequestTotal = new prometheus.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

const dbQueryDuration = new prometheus.Histogram({
  name: 'db_query_duration_seconds',
  help: 'Duration of database queries in seconds',
  labelNames: ['query_type', 'table'],
  registers: [register]
});

app.locals.metrics = {
  httpRequestDuration,
  httpRequestTotal,
  dbQueryDuration,
  register
};

// ==================
// MIDDLEWARE
// ==================

// Security middleware
app.use(helmet());
app.use(cors());

// Body parser
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging middleware
app.use((req, res, next) => {
  const startTime = Date.now();
  // Links this log line to its trace in Jaeger
  const traceId = trace.getActiveSpan()?.spanContext().traceId;
  
  res.on('finish', () => {
    const duration = (Date.now() - startTime) / 1000;
    
    // Health checks and Prometheus scrapes are counted but not logged
    if (!['/health', '/ready', '/metrics'].includes(req.path)) logger.info({
      trace_id: traceId,
      message: 'HTTP Request',
      method: req.method,
      path: req.path,
      status: res.statusCode,
      duration: duration,
      ip: req.ip
    });
    
    // Record Prometheus metrics
    httpRequestDuration.observe({
      method: req.method,
      route: req.route?.path || req.path,
      status_code: res.statusCode
    }, duration);
    
    httpRequestTotal.inc({
      method: req.method,
      route: req.route?.path || req.path,
      status_code: res.statusCode
    });
  });
  
  next();
});

// ==================
// ROUTES
// ==================

// Swagger documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specs, {
  swaggerOptions: {
    url: '/api-docs/swagger.json',
  }
}));

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'UP',
    service: 'product-service',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Ready check endpoint
app.get('/ready', (req, res) => {
  res.status(200).json({
    status: 'READY',
    service: 'product-service',
    timestamp: new Date().toISOString()
  });
});

// Metrics endpoint (for Prometheus)
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

// API routes
app.use('/api/products', productRoutes);

// ==================
// ERROR HANDLING
// ==================

// 404 handler
app.use((req, res) => {
  logger.warn({
    message: 'Route not found',
    method: req.method,
    path: req.path
  });
  
  res.status(404).json({
    error: 'Not Found',
    message: `Route ${req.method} ${req.path} does not exist`,
    timestamp: new Date().toISOString()
  });
});

// Global error handler
app.use((err, req, res, next) => {
  logger.error({
    message: 'Unhandled error',
    error: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method
  });
  
  const statusCode = err.statusCode || 500;
  // Error details are shown to the caller only in development
  const isDev = NODE_ENV === 'development';
  const message = isDev || statusCode < 500 ? err.message : 'Internal Server Error';
  
  res.status(statusCode).json({
    error: message,
    statusCode: statusCode,
    timestamp: new Date().toISOString(),
    ...(isDev && { stack: err.stack })
  });
});

// ==================
// SERVER STARTUP
// ==================

const server = app.listen(PORT, () => {
  logger.info({
    message: 'Product Service started',
    port: PORT,
    environment: NODE_ENV,
    docs: `http://localhost:${PORT}/api-docs`,
    metrics: `http://localhost:${PORT}/metrics`,
    timestamp: new Date().toISOString()
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM signal received: closing HTTP server');
  server.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  logger.info('SIGINT signal received: closing HTTP server');
  server.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
});

module.exports = app;
