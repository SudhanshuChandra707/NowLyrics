using System.IO;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;

namespace NowLyrics.Desktop;

public partial class MainWindow : Window
{
    private const string VirtualHost = "app.nowlyrics";
    private readonly MediaWatcher _watcher = new();
    private NowPlayingDto? _last;
    private bool _pageReady;

    public MainWindow()
    {
        InitializeComponent();
        Loaded += async (_, _) => await InitAsync();
        Closed += (_, _) => _watcher.Dispose();
    }

    private async Task InitAsync()
    {
        var dataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NowLyrics", "WebView2");
        var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
        await Web.EnsureCoreWebView2Async(env);

        var core = Web.CoreWebView2;
        Web.DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, 11, 13, 17);
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
#if !DEBUG
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
#endif
        core.WebMessageReceived += OnWebMessage;
        core.NavigationStarting += (_, _) => _pageReady = false;

        // `NowLyrics.exe --dev` loads the Vite dev server (npm run dev) for live reload.
        var dev = Environment.GetCommandLineArgs().Contains("--dev");
        if (dev)
        {
            core.Navigate("http://localhost:5173/");
        }
        else
        {
            var webDir = Path.Combine(AppContext.BaseDirectory, "web");
            core.SetVirtualHostNameToFolderMapping(VirtualHost, webDir, CoreWebView2HostResourceAccessKind.DenyCors);
            core.Navigate($"https://{VirtualHost}/index.html");
        }

        _watcher.Changed += np => Dispatcher.InvokeAsync(() =>
        {
            _last = np;
            Send(np);
        });
        await _watcher.StartAsync();
    }

    private void Send(NowPlayingDto? np)
    {
        if (!_pageReady || Web.CoreWebView2 == null) return;
        var json = JsonSerializer.Serialize(new { type = "nowPlaying", data = np });
        Web.CoreWebView2.PostWebMessageAsJson(json);
    }

    private async void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var root = doc.RootElement;
            switch (root.GetProperty("type").GetString())
            {
                case "ready":
                    _pageReady = true;
                    Send(_last);
                    _watcher.Refresh();
                    break;
                case "seek":
                    await _watcher.SeekAsync(root.GetProperty("ms").GetDouble());
                    break;
                case "togglePlay":
                    await _watcher.TogglePlayAsync();
                    break;
                case "next":
                    await _watcher.NextAsync();
                    break;
                case "previous":
                    await _watcher.PreviousAsync();
                    break;
                case "toggleFullscreen":
                    ToggleFullscreen();
                    break;
                case "leaveFullscreen": // Esc: never quits, only leaves full screen
                    if (WindowStyle == WindowStyle.None) ToggleFullscreen();
                    break;
                case "exit":
                    Close();
                    break;
            }
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"Bad web message: {ex.Message}");
        }
    }

    private void ToggleFullscreen()
    {
        if (WindowStyle == WindowStyle.None)
        {
            WindowStyle = WindowStyle.SingleBorderWindow;
            ResizeMode = ResizeMode.CanResize;
            WindowState = WindowState.Normal;
        }
        else
        {
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            WindowState = WindowState.Normal; // re-maximise so the borderless window covers the taskbar
            WindowState = WindowState.Maximized;
        }
    }
}
