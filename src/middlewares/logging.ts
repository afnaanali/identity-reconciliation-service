import { Request, Response, NextFunction } from 'express';

/**
 * Custom request logging middleware.
 * Logs method, route, response status, and duration.
 */
export const loggerMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(
      `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} - Status ${res.statusCode} - ${duration}ms`
    );
  });

  next();
};

export default loggerMiddleware;
