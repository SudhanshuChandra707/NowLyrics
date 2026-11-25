using System.IO;
using System.Text.Json;
using System.Windows;

namespace NowLyrics.Desktop;

public partial class App : Application
{
    /// <summary>
    /// `NowLyrics.exe --probe out.json` writes what Windows reports as playing (artwork trimmed)
    /// to out.json and exits, without opening a window. Handy for diagnosing a player.
    /// </summary>
    protected override async void OnStartup(StartupEventArgs e)
    {
        var i = Array.IndexOf(e.Args, "--probe");
        if (i < 0)
        {
            base.OnStartup(e);
            new MainWindow().Show();
            return;
        }

        ShutdownMode = ShutdownMode.OnExplicitShutdown;
        var outPath = i + 1 < e.Args.Length ? e.Args[i + 1] : "probe.json";
        var watcher = new MediaWatcher();
        NowPlayingDto? last = null;
        var got = false;
        watcher.Changed += np => { last = np; got = true; };
        try
        {
            await watcher.StartAsync();
            for (var t = 0; t < 30 && !got; t++) await Task.Delay(100);
            await Task.Delay(400); // let a late thumbnail land
            var trimmed = last == null ? null : last with
            {
                artwork = last.artwork == null ? null : $"{last.artwork[..Math.Min(40, last.artwork.Length)]}… ({last.artwork.Length} chars)"
            };
            File.WriteAllText(outPath, JsonSerializer.Serialize(new
            {
                nowPlaying = trimmed,
                probedAtEpochMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            }, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch (Exception ex)
        {
            File.WriteAllText(outPath, ex.ToString());
        }
        Shutdown();
    }
}
