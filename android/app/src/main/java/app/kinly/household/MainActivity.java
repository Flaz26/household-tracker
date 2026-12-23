package app.kinly.household;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;

/** Opens the live Kinly site, so every site update shows up here without a new APK. */
public class MainActivity extends Activity {
  static final String HOME = "https://flaz26.github.io/household-tracker/";
  WebView web;
  ValueCallback<Uri[]> picker;
  PermissionRequest pending;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().setStatusBarColor(Color.parseColor("#0d0d0d"));
    web = new WebView(this);
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (u.getHost() != null && (u.getHost().endsWith("github.io") || u.getHost().endsWith("supabase.co"))) return false;
        startActivity(new Intent(Intent.ACTION_VIEW, u));
        return true;
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onPermissionRequest(PermissionRequest r) {
        runOnUiThread(() -> {
          pending = r;
          requestPermissions(new String[]{Manifest.permission.CAMERA}, 1);
        });
      }
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (picker != null) picker.onReceiveValue(null);
        picker = cb;
        try { startActivityForResult(p.createIntent(), 2); } catch (Exception e) { picker = null; return false; }
        return true;
      }
    });
    web.loadUrl(HOME);
  }

  @Override public void onRequestPermissionsResult(int c, String[] p, int[] g) {
    if (pending == null) return;
    if (g.length > 0 && g[0] == 0) pending.grant(pending.getResources()); else pending.deny();
    pending = null;
  }

  @Override protected void onActivityResult(int c, int r, Intent d) {
    if (c == 2 && picker != null) { picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r, d)); picker = null; }
  }

  @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
}
