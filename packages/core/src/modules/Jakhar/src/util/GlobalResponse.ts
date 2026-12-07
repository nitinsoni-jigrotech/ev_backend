export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
}

export class GlobalResponse {
  /**
   * Standard 200 OK Response
   */
  static success<T>(message: string, data?: T, meta?: PaginationMeta) {
    const response: any = {
      success: true,
      statusCode: 200,
      message,
      timestamp: new Date().toISOString(),
    };
    if (data !== undefined) {
      response.data = data;
    }
    if (meta !== undefined) {
      response.meta = meta;
    }
    return response;
  }

  /**
   * Standard 201 Created Response
   */
  static created<T>(message: string, data?: T) {
    const response: any = {
      success: true,
      statusCode: 201,
      message,
      timestamp: new Date().toISOString(),
    };
    if (data !== undefined) {
      response.data = data;
    }
    return response;
  }

  /**
   * Standard Error Response (for caught errors that aren't thrown)
   */
  static error(message: string, statusCode = 400, errors?: unknown) {
    const response: any = {
      success: false,
      statusCode,
      message,
      timestamp: new Date().toISOString(),
    };
    // Only include errors if provided, e.g., validation arrays.
    // Avoid passing raw Error objects to prevent stack trace leaks in production.
    if (errors !== undefined) {
      response.errors = errors;
    }
    return response;
  }

  /**
   * Generic Response Helper
   */
  static response<T>(statusCode: number, success: boolean, message: string, data?: T, meta?: PaginationMeta) {
    const response: any = {
      success,
      statusCode,
      message,
      timestamp: new Date().toISOString(),
    };
    if (data !== undefined) {
      response.data = data;
    }
    if (meta !== undefined) {
      response.meta = meta;
    }
    return response;
  }
}
