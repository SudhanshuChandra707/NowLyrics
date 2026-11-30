using System.IO;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;

namespace NowLyrics.Desktop;

public partial class MainWindow : Window
{
    private const string VirtualHost = "app.nowlyrics";
    private const string DevOrigin = "http://localhost:5173";
    /// <summary>The only page allowed in this window (and allowed to send it commands).</summary>
    private string _appOrigin = $"https://{VirtualHost}";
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

        // Security: keep this window on NowLyrics' own page. Web links (e.g. songwriter credits)
        // open in the default browser; anything else is refused. No pop-up windows either.
        core.NavigationStarting += (_, e) =>
        {
            if (IsAppUrl(e.Uri))
            {
                _pageReady = false;
                return;
            }
            e.Cancel = true;
            OpenExternal(e.Uri);
        };
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            OpenExternal(e.Uri);
        };

        // `NowLyrics.exe --dev` loads the Vite dev server (npm run dev) for live reload.
        var dev = Environment.GetCommandLineArgs().Contains("--dev");
        if (dev) _appOrigin = DevOrigin;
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

    private bool IsAppUrl(string uri) =>
        uri.StartsWith(_appOrigin + "/", StringComparison.OrdinalIgnoreCase) ||
        uri.Equals(_appOrigin, StringComparison.OrdinalIgnoreCase);

    /// <summary>Opens http(s) links in the user's default browser; ignores anything else.</summary>
    private static void OpenExternal(string? uri)
    {
        if (!Uri.TryCreate(uri, UriKind.Absolute, out var u)) return;
        if (u.Scheme != Uri.UriSchemeHttps && u.Scheme != Uri.UriSchemeHttp) return;
        try
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"Could not open link: {ex.Message}");
        }
    }

    private async void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        // Only NowLyrics' own page may send commands.
        if (!IsAppUrl(e.Source)) return;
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
                case "openExternal":
                    OpenExternal(root.GetProperty("url").GetString());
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
