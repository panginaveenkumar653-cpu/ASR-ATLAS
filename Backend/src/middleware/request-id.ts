import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function requestId(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const supplied = request.get('X-Request-Id');
  const id = supplied && supplied.length <= 128
    ? supplied
    : randomUUID();
  response.set('X-Request-Id', id);
  next();
}
