export class AppError extends Error {
  constructor(status, code, title, detail, options = {}) {
    super(detail ?? title);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.title = title;
    this.detail = detail ?? title;
    this.retryable = options.retryable ?? false;
  }
}

export function badRequest(code, detail) {
  return new AppError(400, code, 'Invalid request', detail);
}

export function unauthorized(detail = 'A valid owner credential is required.') {
  return new AppError(401, 'unauthorized', 'Unauthorized', detail);
}

export function forbidden(detail = 'The active grant does not permit this operation.') {
  return new AppError(403, 'forbidden', 'Forbidden', detail);
}

export function notFound(resource = 'Resource') {
  return new AppError(404, 'not_found', 'Not found', `${resource} was not found or is not visible to the caller.`);
}

export function conflict(code, detail) {
  return new AppError(409, code, 'Conflict', detail);
}
