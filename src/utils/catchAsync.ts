import { Request, Response, NextFunction } from 'express';

/**
 * Wraps asynchronous Express route handlers to automatically catch
 * errors and forward them to the global error-handling middleware.
 */
export const catchAsync = (fn: Function) => 
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch((err) => next(err));
  };

export default catchAsync;
