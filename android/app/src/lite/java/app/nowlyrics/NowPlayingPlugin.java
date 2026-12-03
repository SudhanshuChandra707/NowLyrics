package app.nowlyrics;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.view.KeyEvent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * NowLyrics (the "lite" flavor): Spotify only, with no notification access.
 *
 * Spotify posts "Device broadcast status" broadcasts (the user turns this on in Spotify's
 * settings): metadatachanged (track, artist, album, length) and playbackstatechanged (playing,
 * position), each stamped with timeSent. That is enough to keep lyrics in sync. Artwork comes
 * from Spotify's public oEmbed endpoint. Play/pause and next/previous are sent as ordinary media
 * button presses; seeking isn't possible.
 *
 * Same JS interface as NowLyrics Pro's plugin ("full" flavor) (web/src/bridge/android.ts).
 */
@CapacitorPlugin(name = "NowPlaying")
public class NowPlayingPlugin extends Plugin {

    private static final String SPOTIFY = "com.spotify.music";

    /** NowLyrics Pro (the "full" flavor), offered for music apps other than Spotify. */

    private static final String PRO = "app.nowlyrics";
    private static final String METADATA_CHANGED = SPOTIFY + ".metadatachanged";
    private static final String PLAYBACK_CHANGED = SPOTIFY + ".playbackstatechanged";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private boolean started = false;

    private String trackId;
    private String title;
    private String artist;
    private String album;
    private long durationMs;
    private boolean playing;
    private long positionMs;
    private long positionAtEpochMs;
    private String artwork;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            long sent = intent.getLongExtra("timeSent", System.currentTimeMillis());
            if (METADATA_CHANGED.equals(action)) {
                String id = intent.getStringExtra("id");
                boolean newTrack = id != null && !id.equals(trackId);
                trackId = id;
                title = intent.getStringExtra("track");
                artist = intent.getStringExtra("artist");
                album = intent.getStringExtra("album");
                // Documented as seconds, sent as milliseconds by current Spotify versions.
                int length = intent.getIntExtra("length", 0);
                durationMs = length > 0 && length < 20000 ? length * 1000L : length;
                if (newTrack) {
                    positionMs = 0;
                    positionAtEpochMs = sent;
                    artwork = null;
                    fetchArtwork(id);
                }
            } else if (PLAYBACK_CHANGED.equals(action)) {
                playing = intent.getBooleanExtra("playing", false);
                positionMs = intent.getIntExtra("playbackPosition", 0);
                positionAtEpochMs = sent;
            } else {
                return;
            }
            publish();
        }
    };

    // ---------- JS API ----------

    @PluginMethod
    public void info(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("edition", "lite");
        ret.put("canSeek", false);
        ret.put("proInstalled", getContext().getPackageManager().getLaunchIntentForPackage(PRO) != null);
        call.resolve(ret);
    }

    /** Opens NowLyrics Pro when it's installed alongside this app. */
    @PluginMethod
    public void openPro(PluginCall call) {
        Context ctx = getContext();
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(PRO);
        if (launch == null) {
            call.reject("NowLyrics Pro is not installed");
            return;
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(launch);
        } catch (Exception e) {
            call.reject("Could not open NowLyrics Pro");
            return;
        }
        call.resolve();
    }

    /** NowLyrics (Spotify edition) needs no special permission. */
    @PluginMethod
    public void hasPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void start(PluginCall call) {
        main.post(() -> {
            if (!started) {
                IntentFilter filter = new IntentFilter();
                filter.addAction(METADATA_CHANGED);
                filter.addAction(PLAYBACK_CHANGED);
                // Spotify's broadcasts come from another app, so the receiver must be exported.
                ContextCompat.registerReceiver(getContext(), receiver, filter, ContextCompat.RECEIVER_EXPORTED);
                started = true;
            }
            publish();
        });
        call.resolve();
    }

    /** Spotify's broadcasts offer no way to seek. */
    @PluginMethod
    public void seek(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void togglePlay(PluginCall call) {
        mediaKey(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
        call.resolve();
    }

    @PluginMethod
    public void next(PluginCall call) {
        mediaKey(KeyEvent.KEYCODE_MEDIA_NEXT);
        call.resolve();
    }

    @PluginMethod
    public void previous(PluginCall call) {
        mediaKey(KeyEvent.KEYCODE_MEDIA_PREVIOUS);
        call.resolve();
    }

    /** Opens Spotify (to play something or change its settings), or its store page. */
    @PluginMethod
    public void openSpotify(PluginCall call) {
        Context ctx = getContext();
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(SPOTIFY);
        if (launch == null) {
            launch = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + SPOTIFY));
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(launch);
        } catch (Exception e) {
            call.reject("Could not open Spotify");
            return;
        }
        call.resolve();
    }

    // ---------- Lifecycle ----------

    @Override
    protected void handleOnDestroy() {
        if (started) {
            try {
                getContext().unregisterReceiver(receiver);
            } catch (IllegalArgumentException ignored) {
                // not registered
            }
            started = false;
        }
        io.shutdownNow();
        super.handleOnDestroy();
    }

    // ---------- Internals ----------

    private void publish() {
        JSObject ev = new JSObject();
        if (title == null || title.isEmpty()) {
            ev.put("playing", JSONObject.NULL);
        } else {
            JSObject np = new JSObject();
            np.put("trackKey", "spotify|" + (trackId != null ? trackId : title + "|" + artist));
            np.put("appName", SPOTIFY);
            np.put("title", title);
            np.put("artist", artist != null ? artist : "");
            if (album != null && !album.isEmpty()) np.put("album", album);
            if (durationMs > 1000) np.put("durationMs", durationMs);
            np.put("positionMs", Math.max(0, positionMs));
            np.put("positionAtEpochMs", positionAtEpochMs > 0 ? positionAtEpochMs : System.currentTimeMillis());
            np.put("rate", 1);
            np.put("isPlaying", playing);
            if (artwork != null) np.put("artwork", artwork);
            ev.put("playing", np);
        }
        notifyListeners("nowPlaying", ev, true);
    }

    /** Sends a media button press to whichever app is playing (Spotify, here). */
    private void mediaKey(int keyCode) {
        main.post(() -> {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            long now = SystemClock.uptimeMillis();
            am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0));
            am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0));
        });
    }

    /** Cover art via Spotify's public oEmbed endpoint (the broadcasts don't include it). */
    private void fetchArtwork(String spotifyUri) {
        if (spotifyUri == null) return;
        final String id = spotifyUri;
        io.execute(() -> {
            try {
                String trackPart = id.substring(id.lastIndexOf(':') + 1);
                String page = "https://open.spotify.com/track/" + trackPart;
                JSONObject meta = new JSONObject(
                    readText("https://open.spotify.com/oembed?url=" + URLEncoder.encode(page, "UTF-8"))
                );
                String thumb = meta.optString("thumbnail_url", "");
                if (thumb.isEmpty()) return;
                byte[] bytes = readBytes(thumb);
                Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bmp == null) return;
                int max = 512;
                if (bmp.getWidth() > max || bmp.getHeight() > max) {
                    float s = (float) max / Math.max(bmp.getWidth(), bmp.getHeight());
                    bmp = Bitmap.createScaledBitmap(bmp, Math.round(bmp.getWidth() * s), Math.round(bmp.getHeight() * s), true);
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.JPEG, 88, out);
                String data = "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                main.post(() -> {
                    if (id.equals(trackId)) {
                        artwork = data;
                        publish();
                    }
                });
            } catch (Exception ignored) {
                // No artwork: the app still works.
            }
        });
    }

    private static String readText(String url) throws Exception {
        return new String(readBytes(url), "UTF-8");
    }

    private static byte[] readBytes(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setRequestProperty("User-Agent", "NowLyrics");
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            c.disconnect();
        }
    }
}
