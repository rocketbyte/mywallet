/** Database errors quote the values they reject, which can be a merchant or an email. */
const QUOTES_VALUES = /^(Mongo|Mongoose|CastError$|ValidationError$|ValidatorError$|BSON)/;

/**
 * An error as it may be logged. Printing the error itself is not safe: one from the
 * Google client holds the whole request, access token included.
 */
export function describeError(error: unknown, depth = 0): Record<string, unknown> {
  if (!(error instanceof Error)) return { name: typeof error };
  const { name, code, cause } = error as Error & { code?: string | number };
  return {
    name,
    ...(code !== undefined && { errorCode: code }),
    ...(!QUOTES_VALUES.test(name) && { message: error.message }),
    frames: (error.stack ?? '')
      .split('\n')
      .filter((line) => /^\s+at /.test(line))
      .slice(0, 8)
      .map((line) => line.trim()),
    ...(cause !== undefined && depth < 3 && { cause: describeError(cause, depth + 1) }),
  };
}
