/**
 * Structured runtime telemetry & ring-buffer error logger for Admin Dashboard.
 * Never logs or exposes secrets, tokens, or password hashes.
 */
class TelemetryService {
  constructor() {
    this.errorLogs = [];
    this.recentEvents = [];
    this.chatStats = {
      allowedCount: 0,
      blockedCount: 0,
      rateLimitedCount: 0,
      deletedByAdminCount: 0,
      recentBlockedReasons: [],
    };
  }

  recordError(scope, message) {
    const safeMsg = String(message || 'Unknown error').slice(0, 260);
    this.errorLogs.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      scope: String(scope || 'server'),
      message: safeMsg,
      timestamp: new Date().toISOString(),
    });
    if (this.errorLogs.length > 50) this.errorLogs.length = 50;
  }

  recordEvent(type, summary, matchId = null) {
    this.recentEvents.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: String(type || 'event'),
      matchId,
      summary: String(summary || '').slice(0, 180),
      timestamp: new Date().toISOString(),
    });
    if (this.recentEvents.length > 40) this.recentEvents.length = 40;
  }

  recordChatAllowed() {
    this.chatStats.allowedCount += 1;
  }

  recordChatBlocked(reason) {
    this.chatStats.blockedCount += 1;
    this.chatStats.recentBlockedReasons.unshift({
      reason: String(reason || 'Moderation violation'),
      timestamp: new Date().toISOString(),
    });
    if (this.chatStats.recentBlockedReasons.length > 15) {
      this.chatStats.recentBlockedReasons.length = 15;
    }
  }

  recordChatRateLimited() {
    this.chatStats.rateLimitedCount += 1;
  }

  recordChatDeleted() {
    this.chatStats.deletedByAdminCount += 1;
  }

  getSnapshot() {
    return {
      chatStats: {
        ...this.chatStats,
        recentBlockedReasons: [...this.chatStats.recentBlockedReasons],
      },
      recentEvents: [...this.recentEvents],
      errorLogs: [...this.errorLogs],
    };
  }
}

export const telemetry = new TelemetryService();
