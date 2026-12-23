/** Error with an HTTP status and a stable machine-readable code (the app translates by code). */
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new ApiError(400, code, message, details);
export const unauthorized = (code = 'ERR_UNAUTHORIZED', message = 'Authentication required') =>
  new ApiError(401, code, message);
export const forbidden = (code = 'ERR_FORBIDDEN', message = 'You do not have access to this resource') =>
  new ApiError(403, code, message);
export const notFound = (code = 'ERR_NOT_FOUND', message = 'Resource not found') =>
  new ApiError(404, code, message);
export const conflict = (code, message, details) => new ApiError(409, code, message, details);
export const unprocessable = (code, message, details) => new ApiError(422, code, message, details);
export const tooMany = (code, message, details) => new ApiError(429, code, message, details);
