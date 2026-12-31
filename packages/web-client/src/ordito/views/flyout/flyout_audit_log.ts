/**
 * Audit-log writer for the ordito flyout mutations.
 *
 * The React mutations log through the useAuditLog hook; ordito views are
 * hook-free, so this module posts to /api/audit-log directly with the
 * module-level auth token. Mirrors hooks/use_audit_log.ts logAudit:
 * never throws (audit failure must not break the mutation).
 */

import type { LogAuditOptions } from '../../../hooks/use_audit_log';
import { authState } from '../auth/auth_state';

/** Posts one audit entry; skips silently without a token, swallows errors. */
export async function logFlyoutAudit(options: LogAuditOptions): Promise<void> {
  const token = authState.token.peek()?.token;
  if (!token) {
    console.warn('[AuditLog] No auth token, skipping audit log');
    return;
  }
  try {
    const response = await fetch('/api/audit-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(options),
    });
    if (!response.ok) {
      console.error('[AuditLog] Failed to log audit entry:', response.status);
    }
  } catch (error) {
    console.error('[AuditLog] Error logging audit entry:', error);
  }
}

/** The audit-ref shape the audited mutation factories expect. */
export const flyoutAuditRef = { current: logFlyoutAudit } as const;
