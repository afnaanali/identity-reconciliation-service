import app from './app';
import config from './config';
import { prisma } from './db';

// Start server listening
const server = app.listen(config.port, () => {
  console.log(`🚀 Identity Reconciliation Service is running on port ${config.port}`);
  console.log(`📄 Swagger documentation is available at http://localhost:${config.port}/api-docs`);
});

const exitHandler = () => {
  if (server) {
    server.close(() => {
      console.log('Server connection pool closed.');
      prisma.$disconnect().then(() => {
        console.log('Prisma client disconnected successfully.');
        process.exit(1);
      });
    });
  } else {
    process.exit(1);
  }
};

const unexpectedErrorHandler = (error: any) => {
  console.error('Unexpected Error: ', error);
  exitHandler();
};

// Listen for uncaught exceptions and rejected promises
process.on('uncaughtException', unexpectedErrorHandler);
process.on('unhandledRejection', unexpectedErrorHandler);

// Handle SIGTERM signal for graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received. Initiating graceful shutdown.');
  if (server) {
    server.close(() => {
      prisma.$disconnect();
    });
  }
});
