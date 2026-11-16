/** An error that is safe to show to the user. `message` is Arabic UI copy. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "العنصر") => new HttpError(404, "NOT_FOUND", `${what} غير موجود.`);
export const forbidden = () => new HttpError(403, "FORBIDDEN", "ليست لديك صلاحية لهذا الإجراء.");
export const unauthorized = () => new HttpError(401, "UNAUTHORIZED", "يرجى تسجيل الدخول أولًا.");
export const badRequest = (message: string, details?: unknown) => new HttpError(400, "BAD_REQUEST", message, details);
export const conflict = (message: string) => new HttpError(409, "CONFLICT", message);
