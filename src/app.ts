import express from 'express';
import swaggerUi from 'swagger-ui-express';
import swaggerJSDoc from 'swagger-jsdoc';
import apiRouter from './routes';
import loggerMiddleware from './middlewares/logging';
import errorHandler from './middlewares/error';
import { ApiError } from './utils/ApiError';

const app = express();

// Request body parser middleware
app.use(express.json());

// Custom request logger middleware
app.use(loggerMiddleware);

// Swagger configuration specs
const swaggerOptions: swaggerJSDoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Identity Reconciliation Service API Documentation',
      version: '1.0.0',
      description: 'Enterprise REST API designed to intelligently identify and reconcile user contacts.',
    },
    servers: [
      {
        url: 'http://localhost:3000',
        description: 'Development Server',
      },
    ],
  },
  // Document paths from routes folder (supports TS in development and JS in production)
  apis: ['./src/routes/*.ts', './dist/src/routes/*.js'],
};

const swaggerSpec = swaggerJSDoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// Mount all API routes under the '/api' prefix
app.use('/api', apiRouter);

// Base health check endpoint
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Catch-all route handler for 404s
app.use((_req, _res, next) => {
  next(new ApiError(404, 'Requested API endpoint was not found'));
});

// Global error handler middleware
app.use(errorHandler);

export default app;
