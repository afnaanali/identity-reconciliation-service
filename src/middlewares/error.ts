import { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/ApiError';
import config from '../config';

/**
 * Global error-handling middleware for Express.
 * Formats errors and returns structured JSON responses.
 */
export const errorHandler = (
  err: any,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  let error = err;

  // Convert non-ApiError instances into the ApiError format
  if (!(error instanceof ApiError)) {
    const statusCode = error.statusCode || 500;
    const message = error.message || 'Internal Server Error';
    error = new ApiError(statusCode, message, false, err.stack);
  }

  const { statusCode, message } = error;

  const response = {
    error: {
      message,
      ...(config.env === 'development' && { stack: error.stack }),
    },
  };

  // Log unexpected errors (500s) to console for server diagnostics
  if (config.env === 'development' || statusCode === 500) {
    console.error(err);
  }

  res.status(statusCode).json(response);
};

export default errorHandler;
