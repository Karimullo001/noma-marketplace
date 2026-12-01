export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 500, code = "INTERNAL_ERROR") {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Avtorizatsiya talab qilinadi.") {
    super(message, 401, "UNAUTHORIZED");
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Ruxsat berilmagan.") {
    super(message, 403, "FORBIDDEN");
  }
}

export class ValidationError extends AppError {
  constructor(message = "Ma'lumotlar noto'g'ri.") {
    super(message, 400, "VALIDATION_ERROR");
  }
}

export class RateLimitError extends AppError {
  constructor(message = "Juda ko'p so'rov yuborildi.") {
    super(message, 429, "RATE_LIMITED");
  }
}

export class ConflictError extends AppError {
  constructor(message = "Ma'lumotlar ziddiyati.") {
    super(message, 409, "CONFLICT");
  }
}
