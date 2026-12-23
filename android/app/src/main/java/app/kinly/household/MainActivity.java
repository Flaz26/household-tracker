package app.kinly.household;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.app.AlertDialog;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.*;
import android.widget.Toast;

/** Opens the live Kinly site, so every site update shows up here without a new APK. */
public class MainActivity extends Activity {
  static final String HOME = "https://flaz26.github.io/household-tracker/";
  WebView web;
  ValueCallback<Uri[]> picker;
  PermissionRequest pending;
  FileChooserIntent chooser;
  Uri photo;

  interface FileChooserIntent { Intent get(); }

  class Bridge {
    @JavascriptInterface public boolean dark() {
      return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }
    @JavascriptInterface public void exit() { runOnUiThread(() -> finish()); }
    /** Web pages in an app cannot download files they made themselves, so the site hands them over here. */
    @JavascriptInterface public void save(String name, String type, String text) {
      String msg = "Could not save the file";
      if (Build.VERSION.SDK_INT >= 29) try {
        ContentValues v = new ContentValues();
        v.put(MediaStore.Downloads.DISPLAY_NAME, name);
        v.put(MediaStore.Downloads.MIME_TYPE, type);
        Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        try (java.io.OutputStream o = getContentResolver().openOutputStream(u)) { o.write(text.getBytes("UTF-8")); }
        msg = "Saved in Downloads: " + name;
      } catch (Exception e) { /* msg already says it failed */ }
      String m = msg;
      runOnUiThread(() -> Toast.makeText(MainActivity.this, m, Toast.LENGTH_LONG).show());
    }
  }

  @Override public void onConfigurationChanged(Configuration c) {
    super.onConfigurationChanged(c);
    web.evaluateJavascript("if(window.applyTheme)applyTheme()", null);
  }

  /** Asks the site for the newest APK number and offers the download when ours is older. */
  void checkUpdate() {
    new Thread(() -> {
      try {
        java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(HOME + "apk/version.json").openConnection();
        c.setConnectTimeout(8000); c.setReadTimeout(8000);
        java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(c.getInputStream()));
        int latest = new org.json.JSONObject(r.readLine()).getInt("code");
        int mine = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        if (latest > mine) runOnUiThread(() -> new AlertDialog.Builder(this)
          .setTitle("New version").setMessage("A new version of the Kinly app is ready.")
          .setPositiveButton("Update", (d, w) -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(HOME + "apk/Kinly.apk"))))
          .setNegativeButton("Later", null).show());
      } catch (Exception e) { /* offline or no file yet: try next time */ }
    }).start();
  }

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
        if (u.toString().startsWith(HOME)) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { /* no app opens this link */ }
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
        chooser = p::createIntent;
        if (!p.isCaptureEnabled() || Build.VERSION.SDK_INT < 29) return choose();
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) return takePhoto();
        requestPermissions(new String[]{Manifest.permission.CAMERA}, 3);
        return true;
      }
    });
    web.addJavascriptInterface(new Bridge(), "KinlyApp");
    web.loadUrl(HOME);
    checkUpdate();
  }

  boolean choose() {
    try { startActivityForResult(chooser.get(), 2); return true; } catch (Exception e) { picker = null; return false; }
  }

  boolean takePhoto() {
    try {
      ContentValues v = new ContentValues();
      v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
      photo = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
      startActivityForResult(new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo), 4);
      return true;
    } catch (Exception e) { return choose(); }
  }

  @Override public void onRequestPermissionsResult(int c, String[] p, int[] g) {
    if (c == 3) {
      ValueCallback<Uri[]> cb = picker;
      boolean ok = g.length > 0 && g[0] == 0 ? takePhoto() : choose();
      if (!ok && cb != null) cb.onReceiveValue(null);
      return;
    }
    if (pending == null) return;
    if (g.length > 0 && g[0] == 0) pending.grant(pending.getResources()); else pending.deny();
    pending = null;
  }

  @Override protected void onActivityResult(int c, int r, Intent d) {
    if (c == 2 && picker != null) { picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r, d)); picker = null; }
    if (c == 4 && picker != null) {
      if (r != RESULT_OK && photo != null) getContentResolver().delete(photo, null, null);
      picker.onReceiveValue(r == RESULT_OK && photo != null ? new Uri[]{photo} : null); picker = null;
    }
  }

  /** The site closes what is open, goes Home, then asks before closing the app. */
  @Override public void onBackPressed() {
    web.evaluateJavascript("window.kinlyBack?(kinlyBack(),1):0", r -> { if (!"1".equals(r)) finish(); });
  }
}
