using System.IO;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace NowLyrics.Desktop;

/// <summary>Mirror of web/src/bridge/types.ts NowPlaying.</summary>
public sealed record NowPlayingDto(
    string trackKey,
    string appName,
    string title,
    string artist,
    string? album,
    double? durationMs,
    double positionMs,
    double positionAtEpochMs,
    double rate,
    bool isPlaying,
    string? artwork);

/// <summary>
/// Watches Windows' Global System Media Transport Controls (the media flyout) and reports the
/// session that is playing: Spotify, browsers, Media Player, etc.
/// </summary>
public sealed class MediaWatcher : IDisposable
{
    private GlobalSystemMediaTransportControlsSessionManager? _manager;
    private readonly List<GlobalSystemMediaTransportControlsSession> _subscribed = new();
    private readonly SemaphoreSlim _gate = new(1, 1);
    private GlobalSystemMediaTransportControlsSession? _active;
    private string? _artKey;
    private string? _artData;
    private int _publishQueued;

    /// <summary>Raised on a background thread with the latest state (null = nothing playing).</summary>
    public event Action<NowPlayingDto?>? Changed;

    public async Task StartAsync()
    {
        _manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        _manager.SessionsChanged += (_, _) => { Resubscribe(); QueuePublish(); };
        _manager.CurrentSessionChanged += (_, _) => QueuePublish();
        Resubscribe();
        QueuePublish();
    }

    public void Refresh() => QueuePublish();

    public async Task SeekAsync(double ms)
    {
        var s = _active;
        if (s != null) await s.TryChangePlaybackPositionAsync(TimeSpan.FromMilliseconds(ms).Ticks);
    }

    public async Task TogglePlayAsync()
    {
        var s = _active;
        if (s != null) await s.TryTogglePlayPauseAsync();
    }

    public async Task NextAsync()
    {
        var s = _active;
        if (s != null) await s.TrySkipNextAsync();
    }

    public async Task PreviousAsync()
    {
        var s = _active;
        if (s != null) await s.TrySkipPreviousAsync();
    }

    private void Resubscribe()
    {
        lock (_subscribed)
        {
            foreach (var s in _subscribed)
            {
                s.MediaPropertiesChanged -= OnSessionEvent;
                s.PlaybackInfoChanged -= OnSessionEvent;
                s.TimelinePropertiesChanged -= OnSessionEvent;
            }
            _subscribed.Clear();
            if (_manager == null) return;
            foreach (var s in _manager.GetSessions())
            {
                s.MediaPropertiesChanged += OnSessionEvent;
                s.PlaybackInfoChanged += OnSessionEvent;
                s.TimelinePropertiesChanged += OnSessionEvent;
                _subscribed.Add(s);
            }
        }
    }

    private void OnSessionEvent(GlobalSystemMediaTransportControlsSession sender, object args) => QueuePublish();

    /// <summary>Coalesces bursts of events (players fire several at once) into one publish.</summary>
    private void QueuePublish()
    {
        if (Interlocked.Exchange(ref _publishQueued, 1) == 1) return;
        _ = Task.Run(async () =>
        {
            await Task.Delay(60);
            Interlocked.Exchange(ref _publishQueued, 0);
            await PublishAsync();
        });
    }

    private async Task PublishAsync()
    {
        await _gate.WaitAsync();
        try
        {
            var session = PickSession();
            _active = session;
            Changed?.Invoke(session == null ? null : await DescribeAsync(session));
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"MediaWatcher: {ex}");
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>Prefer whatever is actually playing; otherwise the session Windows considers current.</summary>
    private GlobalSystemMediaTransportControlsSession? PickSession()
    {
        if (_manager == null) return null;
        var sessions = _manager.GetSessions();
        var playing = sessions.FirstOrDefault(s =>
            s.GetPlaybackInfo()?.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing);
        if (playing != null) return playing;
        if (_active != null && sessions.Any(s => s.SourceAppUserModelId == _active.SourceAppUserModelId))
            return sessions.First(s => s.SourceAppUserModelId == _active.SourceAppUserModelId);
        return _manager.GetCurrentSession() ?? sessions.FirstOrDefault();
    }

    private async Task<NowPlayingDto?> DescribeAsync(GlobalSystemMediaTransportControlsSession s)
    {
        var props = await s.TryGetMediaPropertiesAsync();
        if (props == null || string.IsNullOrWhiteSpace(props.Title)) return null;

        var info = s.GetPlaybackInfo();
        var timeline = s.GetTimelineProperties();

        var artist = !string.IsNullOrWhiteSpace(props.Artist) ? props.Artist : props.AlbumArtist ?? "";
        var key = $"{s.SourceAppUserModelId}|{props.Title}|{artist}";

        var duration = (timeline.EndTime - timeline.StartTime).TotalMilliseconds;
        var updated = timeline.LastUpdatedTime.Year < 2000 ? DateTimeOffset.UtcNow : timeline.LastUpdatedTime;
        var position = (timeline.Position - timeline.StartTime).TotalMilliseconds;

        // Thumbnails can arrive a moment after the title; keep retrying until we get one for this track.
        if (_artKey != key)
        {
            _artKey = key;
            _artData = null;
        }
        if (_artData == null && props.Thumbnail != null)
            _artData = await ReadThumbnailAsync(props.Thumbnail);

        return new NowPlayingDto(
            trackKey: key,
            appName: s.SourceAppUserModelId ?? "",
            title: props.Title,
            artist: artist,
            album: string.IsNullOrWhiteSpace(props.AlbumTitle) ? null : props.AlbumTitle,
            durationMs: duration > 1000 ? duration : null,
            positionMs: Math.Max(0, position),
            positionAtEpochMs: updated.ToUnixTimeMilliseconds(),
            rate: info?.PlaybackRate ?? 1.0,
            isPlaying: info?.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing,
            artwork: _artData);
    }

    private static async Task<string?> ReadThumbnailAsync(IRandomAccessStreamReference reference)
    {
        try
        {
            using var stream = await reference.OpenReadAsync();
            if (stream.Size == 0) return null;
            using var ms = new MemoryStream();
            await stream.AsStreamForRead().CopyToAsync(ms);
            var type = string.IsNullOrEmpty(stream.ContentType) ? "image/png" : stream.ContentType;
            return $"data:{type};base64,{Convert.ToBase64String(ms.ToArray())}";
        }
        catch
        {
            return null;
        }
    }

    public void Dispose()
    {
        _manager = null;
        Resubscribe();
    }
}
