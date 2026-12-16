/**
 * The single client-side error class for API failures, shared by the HTTP
 * client (`src/client/api.ts`) and the browser demo (`src/client/demo.ts`) so surfaces can
 * rely on `instanceof ApiError` identically in both modes. `data` carries the
 * parsed error body (`{ error, code?, ...details }`) exactly as the server
 * serializes it.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: unknown,
  ) {
    super(message);
  }
}
