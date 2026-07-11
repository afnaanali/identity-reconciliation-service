import { Request, Response, NextFunction } from 'express';
import { AnyZodObject, ZodError } from 'zod';

/**
 * Request validation middleware using Zod.
 * Validates req.body, req.query, or req.params.
 */
export const validate = (schema: AnyZodObject) => 
  (req: Request, res: Response, next: NextFunction) => {
    try {
      schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        // Collect and join all validation messages
        const errorMessage = error.errors.map((detail) => detail.message).join('; ');
        res.status(400).json({ error: errorMessage });
        return;
      }
      next(error);
    }
  };

export default validate;
