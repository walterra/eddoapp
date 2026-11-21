interface OpenErrorDetails {
  name?: string;
  code?: string;
  message?: string;
  stack?: string;
  status?: number;
  cause?: OpenErrorDetails;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function redact(text: string): string {
  return text
    .replace(/https?:\/\/[^\s<>"']+/gi, '[redacted URL]')
    .replace(
      /\b(?:authorization|(?:set-)?cookie|[\w-]*(?:api[_ -]?key|password|secret|token))["']?\s*[:=][\s\S]*/i,
      '[redacted credentials]',
    )
    .replace(/\b(?:Basic|Bearer)\s+\S+/gi, '[redacted credentials]');
}

function diagnosticText(value: unknown, limit: number): string | undefined {
  return typeof value === 'string' ? redact(value).slice(0, limit) : undefined;
}

function stackFrames(stack: string): string {
  return stack
    .split('\n')
    .slice(1)
    .filter((line) => /^\s+at /.test(line))
    .slice(0, 10)
    .map((line) => redact(line).slice(0, 500))
    .join('\n');
}

/** Logs diagnostic fields from SDK and native errors without copying SDK payloads. */
export function describeRuntimeOpenError(error: unknown, depth = 0): OpenErrorDetails {
  if (depth >= 6) return { message: 'Further causes omitted' };
  const fields = asRecord(error);
  if (!fields) return { message: 'Non-object rejection' };

  const { name, code, message, stack, status } = fields;
  const cause: unknown = asRecord(fields.data)?.cause ?? fields.cause;
  return {
    name: diagnosticText(name, 100),
    code: diagnosticText(code, 100),
    message: diagnosticText(message, 500),
    stack: typeof stack === 'string' ? stackFrames(stack) : undefined,
    status: typeof status === 'number' ? status : undefined,
    cause: cause == null ? undefined : describeRuntimeOpenError(cause, depth + 1),
  };
}
