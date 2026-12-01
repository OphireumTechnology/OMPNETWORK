import type { NextFunction, Request, RequestHandler, Response } from 'express';

// Express 4 does not forward rejected handler promises to error middleware.
export function asyncRoute<T extends Request>(
  handler: (req: T, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    void handler(req as T, res, next).catch(next);
  };
}
