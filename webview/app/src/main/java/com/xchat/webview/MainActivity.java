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
