package app.nowlyrics;

import android.service.notification.NotificationListenerService;

/**
 * Exists only so the user can grant "notification access", which is what Android requires
 * before MediaSessionManager.getActiveSessions() will list other apps' media sessions.
 * NowLyrics never reads notification contents.
 */
public class MediaListenerService extends NotificationListenerService {}
