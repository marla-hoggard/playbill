export class AppError extends Error {
  statusCode: number;
  data?: object;

  constructor(options: {
    message: string;
    statusCode?: number;
    data?: object;
  }) {
    super(options.message);
    this.name = this.constructor.name;
    this.statusCode = options.statusCode ?? 400;
    this.data = options.data;
  }
}

export class DuplicateResourceError extends AppError {
  field: string;

  constructor(field: string, message?: string) {
    super({
      message: message ?? `${field} already exists`,
      statusCode: 409,
      data: { field },
    });
    this.name = 'DuplicateResourceError';
    this.field = field;
  }
}

export class NotFoundError extends AppError {
  constructor({
    resourceName,
    message,
    data,
  }: {
    resourceName?: string;
    message?: string;
    data: object;
  }) {
    super({
      message: message ?? `${resourceName ?? 'Resource'} not found`,
      statusCode: 404,
      data,
    });
    this.name = 'NotFoundError';
  }
}
