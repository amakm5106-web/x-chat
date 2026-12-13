package com.xchat.webview;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import java.util.ArrayList;
import java.util.List;

/**
 * X Chat shell: the webapp IS the app (identical UI/features, instant
 * updates via web deploy, no reinstall). Primary origin is Vercel
 * (no VPN needed in Myanmar); Cloudflare is the fallback.
 *
 * Permissions are NATIVE Android permissions: the web layer never sees a
 * browser permission prompt. Camera/mic/location/notification requests
 * from the page are translated into native runtime permission requests
 * (with a Burmese rationale dialog first), and the page is granted access
 * only after the user grants the native permission.
 */
public class MainActivity extends Activity {
    // Vercel origin only: Cloudflare has DNS problems in Myanmar.
    private static final String PRIMARY = "https://unofficial-telegram-web.vercel.app/";
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPermission;
    private String pendingGeoOrigin;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private boolean triedFallback = false;
    private static final int REQ_FILE = 1001;
    private static final int REQ_PERM = 1002;
    private static final int REQ_GEO = 1003;
    private static final int REQ_NOTIFY = 1004;

    private static boolean isAllowedHost(String host) {
        return "unofficial-telegram-web.vercel.app".equals(host)
                || "phoosar-api-mm.vercel.app".equals(host);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        setContentView(web);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    this::handleBackPress);
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Hardening: no local file access from web content, no mixed
        // content, no zoom, safe browsing on. No JS bridge object is
        // exposed to the page at all.
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " XChatAndroid/3.0.0");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri url = r.getUrl();
                if ("https".equals(url.getScheme()) && isAllowedHost(url.getHost())) {
                    return false; // stay inside the app, no URL bar
                }
                // External links open in the system browser, but only
                // safe schemes: never intent:/file:/javascript: etc.
                String scheme = url.getScheme();
                if ("https".equals(scheme) || "http".equals(scheme)
                        || "tel".equals(scheme) || "mailto".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (Exception ignored) {}
                }
                return true;
            }

            @Override
            public void onReceivedSslError(WebView v, SslErrorHandler handler, SslError error) {
                handler.cancel(); // never proceed past a bad certificate
                Toast.makeText(MainActivity.this,
                        "လုံခြုံရေး စစ်ဆေးမှု မအောင်မြင်လို့ စာမျက်နှာကို မဖွင့်ပါ",
                        Toast.LENGTH_LONG).show();
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame() && !triedFallback) {
                    triedFallback = true;
                    Toast.makeText(MainActivity.this,
                            "အင်တာနက် ချိတ်ဆက်မှု စစ်ပြီး ပြန်ကြိုးစားနေပါတယ်…",
                            Toast.LENGTH_LONG).show();
                    v.postDelayed(() -> v.loadUrl(PRIMARY), 3000);
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent intent = params.createIntent();
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(intent, REQ_FILE);
                } catch (Exception ex) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                // Only our own origins may ask for camera/mic.
                if (!isAllowedHost(request.getOrigin().getHost())) {
                    request.deny();
                    return;
                }
                List<String> need = new ArrayList<>();
                boolean wantsCamera = false, wantsMic = false;
                for (String res : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                        wantsCamera = true;
                        if (checkSelfPermission(Manifest.permission.CAMERA)
                                != PackageManager.PERMISSION_GRANTED) {
                            need.add(Manifest.permission.CAMERA);
                        }
                    }
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                        wantsMic = true;
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                                != PackageManager.PERMISSION_GRANTED) {
                            need.add(Manifest.permission.RECORD_AUDIO);
                        }
                    }
                }
                if (need.isEmpty()) {
                    // Grant ONLY camera/mic, never protected-media/MIDI.
                    List<String> grant = new ArrayList<>();
                    for (String res : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)
                                || PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                            grant.add(res);
                        }
                    }
                    if (grant.isEmpty()) request.deny();
                    else request.grant(grant.toArray(new String[0]));
                } else {
                    pendingPermission = request;
                    String what = wantsCamera && wantsMic ? "ကင်မရာနဲ့ မိုက်ခရိုဖုန်း"
                            : wantsCamera ? "ကင်မရာ" : "မိုက်ခရိုဖုန်း";
                    askNative(what + " သုံးခွင့်",
                            "ဖုန်းခေါ်ဆိုမှု / အသံသွင်းမှု / ဗီဒီယိုအတွက် " + what
                                    + " သုံးခွင့် လိုအပ်ပါတယ်။ ခွင့်ပြုမှ ဆက်လုပ်လို့ရပါမယ်။",
                            need.toArray(new String[0]), REQ_PERM,
                            () -> {
                                if (pendingPermission != null) {
                                    pendingPermission.deny();
                                    pendingPermission = null;
                                }
                            });
                }
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin, GeolocationPermissions.Callback cb) {
                Uri uri = Uri.parse(origin);
                if (!isAllowedHost(uri.getHost())) {
                    cb.invoke(origin, false, false);
                    return;
                }
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED
                        || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED) {
                    cb.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = cb;
                    askNative("တည်နေရာ သုံးခွင့်",
                            "သင့်ဒေသကို အလိုအလျောက် ရွေးပေးဖို့ တည်နေရာ သုံးခွင့် "
                                    + "လိုအပ်ပါတယ်။ တိကျတဲ့ GPS ကို သိမ်းမထားပါ။",
                            new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION},
                            REQ_GEO,
                            () -> {
                                if (pendingGeoCallback != null) {
                                    pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
                                    pendingGeoCallback = null;
                                    pendingGeoOrigin = null;
                                }
                            });
                }
            }
        });
        web.setDownloadListener((url, ua, cd, mime, len) -> {
            if (url == null || !url.startsWith("https://")) return;
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                req.setMimeType(mime);
                req.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(
                        Environment.DIRECTORY_DOWNLOADS, "xchat-download");
                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (dm != null) dm.enqueue(req);
                Toast.makeText(this, "Download စတင်ပါပြီ", Toast.LENGTH_SHORT).show();
            } catch (Exception ignored) {}
        });
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            askNative("အသိပေးချက် ပြခွင့်",
                    "စာအသစ် ရောက်လာရင် အသိပေးနိုင်ဖို့ အသိပေးချက် ပြခွင့် လိုအပ်ပါတယ်။",
                    new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY, null);
        }
        if (saved != null) {
            web.restoreState(saved);
        } else {
            web.loadUrl(PRIMARY);
        }
    }

    /** Burmese rationale first, then the native Android permission dialog. */
    private void askNative(String title, String message, String[] perms,
                           int reqCode, Runnable onDecline) {
        new AlertDialog.Builder(this)
                .setTitle(title)
                .setMessage(message)
                .setPositiveButton("ခွင့်ပြုမယ်",
                        (d, w) -> requestPermissions(perms, reqCode))
                .setNegativeButton("မလိုသေးပါ", (d, w) -> {
                    if (onDecline != null) onDecline.run();
                })
                .setOnCancelListener(d -> {
                    if (onDecline != null) onDecline.run();
                })
                .show();
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req == REQ_FILE && fileCallback != null) {
            Uri[] uris = null;
            if (result == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    uris = new Uri[n];
                    for (int i = 0; i < n; i++) {
                        uris[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(uris);
            fileCallback = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        if (req == REQ_PERM && pendingPermission != null) {
            // Grant the page only what the user actually granted natively.
            List<String> granted = new ArrayList<>();
            for (String res : pendingPermission.getResources()) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)
                        && checkSelfPermission(Manifest.permission.CAMERA)
                        == PackageManager.PERMISSION_GRANTED) {
                    granted.add(res);
                }
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)
                        && checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED) {
                    granted.add(res);
                }
            }
            if (granted.isEmpty()) {
                pendingPermission.deny();
                Toast.makeText(this, "ခွင့်ပြုချက် မရလို့ ဆက်လုပ်လို့ မရပါ။ "
                                + "Settings > Apps > X Chat > Permissions မှာ ဖွင့်ပေးနိုင်ပါတယ်။",
                        Toast.LENGTH_LONG).show();
            } else {
                pendingPermission.grant(granted.toArray(new String[0]));
            }
            pendingPermission = null;
        }
        if (req == REQ_GEO && pendingGeoCallback != null) {
            boolean ok = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED
                    || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED;
            pendingGeoCallback.invoke(pendingGeoOrigin, ok, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        }
    }

    private boolean backInFlight = false;

    /**
     * Stepwise Back: webapp closes its top layer first (sheet/viewer/
     * chat/tab), then WebView history, exit only at root.
     * NOTE: targetSdk 36 enables predictive back by default, so on
     * Android 13+ onBackPressed() is NOT called — the
     * OnBackInvokedCallback registered in onCreate is the real path.
     * onBackPressed() below only serves older Android versions.
     */
    private void handleBackPress() {
        if (backInFlight) return; // one layer per press, no double-close
        backInFlight = true;
        web.evaluateJavascript(
                "window.__xchatBack && window.__xchatBack() ? 'handled' : 'no'",
                value -> {
                    backInFlight = false;
                    if (value != null && value.contains("handled")) return;
                    if (web.canGoBack()) web.goBack();
                    else finish();
                });
    }

    @Override
    public void onBackPressed() {
        handleBackPress();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        // Instant updates: revalidate the shell on every resume.
        web.evaluateJavascript(
                "window.__xchatCheckUpdate && window.__xchatCheckUpdate()", null);
    }
}
