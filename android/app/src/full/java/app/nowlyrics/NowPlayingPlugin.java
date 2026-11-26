package app.nowlyrics;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * Reports the active media session (Spotify, YouTube Music, ...) to the web UI as a
 * NowPlaying object (see web/src/bridge/types.ts) and forwards seek / play-pause back.
 */
@CapacitorPlugin(name = "NowPlaying")
public class NowPlayingPlugin extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());
    private MediaSessionManager manager;
    private final List<MediaController> controllers = new ArrayList<>();
    private final List<MediaController.Callback> callbacks = new ArrayList<>();
    private MediaController active;
    private boolean started = false;
    private Boolean lastPermission = null;

    private String artKey;
    private String artData;

    private final MediaSessionManager.OnActiveSessionsChangedListener sessionsListener = list -> {
        attach(list);
        publish();
    };

    private final Runnable publishRunnable = this::publishNow;

    // ---------- JS API ----------

    /** Which edition this is and what it can do (see web/src/bridge/android.ts). */
    @PluginMethod
    public void info(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("edition", "full");
        ret.put("canSeek", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void hasPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", isGranted());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!isGranted()) {
            call.reject("Notification access not granted");
            return;
        }
        main.post(() -> {
            startWatching();
            publishNow();
        });
        call.resolve();
    }

    @PluginMethod
    public void seek(PluginCall call) {
        long ms = call.getData().optLong("ms", 0);
        main.post(() -> {
            if (active != null) active.getTransportControls().seekTo(ms);
        });
        call.resolve();
    }

    @PluginMethod
    public void togglePlay(PluginCall call) {
        main.post(() -> {
            if (active == null) return;
            PlaybackState st = active.getPlaybackState();
            if (st != null && st.getState() == PlaybackState.STATE_PLAYING) {
                active.getTransportControls().pause();
            } else {
                active.getTransportControls().play();
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void next(PluginCall call) {
        main.post(() -> {
            if (active != null) active.getTransportControls().skipToNext();
        });
        call.resolve();
    }

    @PluginMethod
    public void previous(PluginCall call) {
        main.post(() -> {
            if (active != null) active.getTransportControls().skipToPrevious();
        });
        call.resolve();
    }

    // ---------- Lifecycle ----------

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        // The user may be returning from the notification-access settings screen.
        boolean granted = isGranted();
        if (lastPermission == null || lastPermission != granted) {
            lastPermission = granted;
            JSObject ev = new JSObject();
            ev.put("granted", granted);
            notifyListeners("permissionChanged", ev, true);
        }
        if (started) publish();
    }

    @Override
    protected void handleOnDestroy() {
        stopWatching();
        super.handleOnDestroy();
    }

    private boolean isGranted() {
        return NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName());
    }

    private ComponentName listenerComponent() {
        return new ComponentName(getContext(), MediaListenerService.class);
    }

    private void startWatching() {
        if (started) return;
        manager = (MediaSessionManager) getContext().getSystemService(Context.MEDIA_SESSION_SERVICE);
        try {
            manager.addOnActiveSessionsChangedListener(sessionsListener, listenerComponent(), main);
            attach(manager.getActiveSessions(listenerComponent()));
            started = true;
        } catch (SecurityException e) {
            // Access was revoked between the check and now.
            started = false;
        }
    }

    private void stopWatching() {
        detachAll();
        if (manager != null) manager.removeOnActiveSessionsChangedListener(sessionsListener);
        started = false;
    }

    private void attach(List<MediaController> list) {
        detachAll();
        if (list == null) return;
        for (MediaController c : list) {
            MediaController.Callback cb = new MediaController.Callback() {
                @Override
                public void onMetadataChanged(MediaMetadata metadata) {
                    publish();
                }

                @Override
                public void onPlaybackStateChanged(PlaybackState state) {
                    publish();
                }

                @Override
                public void onSessionDestroyed() {
                    publish();
                }
            };
            c.registerCallback(cb, main);
            controllers.add(c);
            callbacks.add(cb);
        }
    }

    private void detachAll() {
        for (int i = 0; i < controllers.size(); i++) {
            controllers.get(i).unregisterCallback(callbacks.get(i));
        }
        controllers.clear();
        callbacks.clear();
    }

    // ---------- Publishing ----------

    /** Players fire several callbacks at once; coalesce them. */
    private void publish() {
        main.removeCallbacks(publishRunnable);
        main.postDelayed(publishRunnable, 60);
    }

    private void publishNow() {
        active = pick();
        JSObject ev = new JSObject();
        JSObject np = active == null ? null : describe(active);
        ev.put("playing", np == null ? JSONObject.NULL : np);
        notifyListeners("nowPlaying", ev, true);
    }

    /** Prefer a session that is actually playing; else keep the previous one; else the first. */
    private MediaController pick() {
        for (MediaController c : controllers) {
            PlaybackState st = c.getPlaybackState();
            if (st != null && st.getState() == PlaybackState.STATE_PLAYING && c.getMetadata() != null) return c;
        }
        if (active != null) {
            for (MediaController c : controllers) {
                if (c.getPackageName().equals(active.getPackageName()) && c.getMetadata() != null) return c;
            }
        }
        for (MediaController c : controllers) {
            if (c.getMetadata() != null) return c;
        }
        return null;
    }

    private JSObject describe(MediaController c) {
        MediaMetadata md = c.getMetadata();
        if (md == null) return null;
        String title = text(md, MediaMetadata.METADATA_KEY_TITLE);
        if (title == null || title.isEmpty()) title = text(md, MediaMetadata.METADATA_KEY_DISPLAY_TITLE);
        if (title == null || title.isEmpty()) return null;

        String artist = text(md, MediaMetadata.METADATA_KEY_ARTIST);
        if (artist == null || artist.isEmpty()) artist = text(md, MediaMetadata.METADATA_KEY_ALBUM_ARTIST);
        if (artist == null || artist.isEmpty()) artist = text(md, MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE);
        if (artist == null) artist = "";
        String album = text(md, MediaMetadata.METADATA_KEY_ALBUM);
        long duration = md.getLong(MediaMetadata.METADATA_KEY_DURATION);

        String key = c.getPackageName() + "|" + title + "|" + artist;

        PlaybackState st = c.getPlaybackState();
        boolean playing = st != null && st.getState() == PlaybackState.STATE_PLAYING;
        long position = st != null ? st.getPosition() : 0;
        float rate = st != null && st.getPlaybackSpeed() > 0 ? st.getPlaybackSpeed() : 1f;
        // getLastPositionUpdateTime() is on the elapsedRealtime clock; convert to wall-clock ms.
        long updatedEpoch = System.currentTimeMillis();
        if (st != null && st.getLastPositionUpdateTime() > 0) {
            updatedEpoch -= SystemClock.elapsedRealtime() - st.getLastPositionUpdateTime();
        }

        if (!key.equals(artKey)) {
            artKey = key;
            artData = null;
        }
        if (artData == null) artData = encodeArt(md);

        JSObject np = new JSObject();
        np.put("trackKey", key);
        np.put("appName", c.getPackageName());
        np.put("title", title);
        np.put("artist", artist);
        if (album != null && !album.isEmpty()) np.put("album", album);
        if (duration > 1000) np.put("durationMs", duration);
        np.put("positionMs", Math.max(0, position));
        np.put("positionAtEpochMs", updatedEpoch);
        np.put("rate", rate);
        np.put("isPlaying", playing);
        if (artData != null) np.put("artwork", artData);
        return np;
    }

    private static String text(MediaMetadata md, String key) {
        CharSequence cs = md.getText(key);
        return cs == null ? null : cs.toString().trim();
    }

    private static String encodeArt(MediaMetadata md) {
        Bitmap bmp = md.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART);
        if (bmp == null) bmp = md.getBitmap(MediaMetadata.METADATA_KEY_ART);
        if (bmp == null) bmp = md.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON);
        if (bmp == null) return null;
        try {
            int max = 512;
            int w = bmp.getWidth(), h = bmp.getHeight();
            if (w > max || h > max) {
                float s = (float) max / Math.max(w, h);
                bmp = Bitmap.createScaledBitmap(bmp, Math.round(w * s), Math.round(h * s), true);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 88, out);
            return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }
}
