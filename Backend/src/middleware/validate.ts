import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';

export function validateBody(schema: ZodType) {
  return (request: Request, _response: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const message = issue
        ? `${issue.path.join('.') || 'input'}: ${issue.message}`
        : 'Invalid input';
      const error = new Error(message) as Error & {
        statusCode: number;
        code: string;
      };
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      next(error);
      return;
    }
    request.body = parsed.data;
    next();
  };
}
