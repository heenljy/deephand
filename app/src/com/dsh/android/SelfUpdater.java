package com.dsh.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.ProgressDialog;
import android.content.*;
import android.content.pm.*;
import android.net.*;
import android.os.*;
import android.provider.Settings;
import android.widget.Toast;
import org.json.*;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

@SuppressWarnings("deprecation")
final class SelfUpdater {
    private final Activity activity;
    private final SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private boolean active, busy, manual;
    private volatile boolean cancelled;
    private AlertDialog dialog;
    private ReleasePolicy waiting, permission, downloaded;
    private File apk;
    private final Runnable automatic = new Runnable() { public void run() { check(false); } };

    SelfUpdater(Activity owner) {
        activity = owner;
        prefs = owner.getSharedPreferences("deephand-updates", Context.MODE_PRIVATE);
    }

    void resume() {
        active = true;
        if (permission != null) {
            ReleasePolicy release = permission;
            permission = null;
            if (allowed()) install(release);
            else ready(release);
        } else if (downloaded != null) {
            ReleasePolicy release = downloaded;
            downloaded = null;
            ready(release);
        } else if (waiting != null) {
            ReleasePolicy release = waiting;
            waiting = null;
            offer(release);
        } else ui.postDelayed(automatic, 8000);
    }

    void pause() { active = false; ui.removeCallbacks(automatic); }

    void destroy() {
        pause();
        cancelled = true;
        io.shutdownNow();
        if (page != null) page.dismiss();
        ui.removeCallbacksAndMessages(null);
        if (dialog != null) dialog.dismiss();
    }

    private boolean enabled() { return prefs.getBoolean("automatic", true); }

    private void show(AlertDialog d) {
        if (!active || activity.isFinishing() || activity.isDestroyed()) return;
        if (dialog != null) dialog.dismiss();
        dialog = d;
        d.show();
    }

    private UpdatePage page;
    void settings(boolean dark) {
        if (!active || activity.isFinishing() || activity.isDestroyed()) return;
        if (page != null && page.isShowing()) return;
        page = new UpdatePage(activity, dark, prefs, new Runnable() {
            public void run() { check(true); }
        });
        page.show();
        page.refresh(busy);
    }

    private void message(String title, String detail) {
        show(new AlertDialog.Builder(activity).setTitle(title).setMessage(detail)
                .setPositiveButton("知道了",null).create());
    }

    private void check(boolean user) {
        if (busy || !active) return;
        long elapsed = System.currentTimeMillis() - prefs.getLong("last",0);
        if (!user && ((page != null && page.isShowing()) || !enabled() || (elapsed >= 0 && elapsed < 86400000L)
                || (dialog != null && dialog.isShowing()))) return;
        busy = true;
        manual = user;
        if (page != null) page.refresh(true);
        io.execute(new Runnable() { public void run() {
            try {
                ReleasePolicy release = latest();
                prefs.edit().putLong("last", System.currentTimeMillis()).apply();
                ui.post(new Runnable() { public void run() {
                    busy = false;
                    if (page != null) page.refresh(false);
                    if (!manual && !enabled()) return;
                    if (release != null) {
                        if (active) offer(release); else waiting = release;
                    } else if (manual) message("暂无更新","当前版本 " + BuildConfig.APP_VERSION + "，已是最新版本。");
                }});
            } catch (Exception e) {
                ui.post(new Runnable() { public void run() {
                    busy = false;
                    if (page != null) page.refresh(false);
                    if (manual) message("检查失败",e instanceof IllegalArgumentException
                        ? "发布信息不完整，已停止更新。" : "无法读取 GitHub 发布信息，请检查网络后重试。");
                }});
            }
        }});
    }

    private static HttpURLConnection open(String link) throws IOException {
        URL url = new URL(link);
        for (int i = 0; i < 5 && ReleasePolicy.trusted(url); i++) {
            HttpURLConnection c = (HttpURLConnection)url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(12000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "deephand/" + BuildConfig.APP_VERSION);
            c.setRequestProperty("Accept-Encoding","identity");
            try {
                int status = c.getResponseCode();
                if (status == 200) return c;
                String location = c.getHeaderField("Location");
                if (status < 300 || status >= 400 || location == null) throw new IOException("HTTP " + status);
                url = new URL(url,location);
            } catch (IOException e) { c.disconnect(); throw e; }
            c.disconnect();
        }
        throw new IOException("无效的下载地址");
    }

    private ReleasePolicy latest() throws Exception {
        HttpURLConnection c = open(ReleasePolicy.FEED);
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) != -1;) {
                if (data.size()+n > 4*1024*1024) throw new IOException();
                data.write(buf,0,n);
            }
        } finally { c.disconnect(); }
        JSONArray list = new JSONArray(data.toString("UTF-8"));
        int best = installed().versionCode;
        JSONObject chosen = null;
        String version = "";
        for (int i=0;i<list.length();i++) {
            JSONObject r = list.getJSONObject(i);
            String tag = r.getString("tag_name");
            int code = ReleasePolicy.code(tag);
            if (r.getBoolean("draft") || r.getBoolean("prerelease") || code <= best) continue;
            JSONArray assets = r.getJSONArray("assets");
            for (int j=0;j<assets.length();j++) {
                JSONObject a = assets.getJSONObject(j);
                if (ReleasePolicy.name(tag).equals(a.optString("name")) && "uploaded".equals(a.optString("state"))) {
                    best = code;
                    chosen = a;
                    version = tag;
                    break;
                }
            }
        }
        return chosen == null ? null : new ReleasePolicy(version, chosen.optString("name"),chosen.optLong("size"),
            chosen.optString("digest"),chosen.optString("browser_download_url"));
    }

    private void offer(ReleasePolicy release) {
        ConnectivityManager cm = (ConnectivityManager)activity.getSystemService(Context.CONNECTIVITY_SERVICE);
        boolean metered = cm == null || cm.isActiveNetworkMetered();
        String info = "deephand " + BuildConfig.APP_VERSION + " → " + release.version +
                String.format(Locale.ROOT,"\nGitHub · %.1f MB",release.size/1000000.0) +
                (metered ? "\n当前网络可能按流量计费。" : "");
        show(new AlertDialog.Builder(activity).setTitle("发现新版本").setMessage(info)
            .setNegativeButton("稍后",null).setPositiveButton("下载更新",new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int i) { download(release); }
            }).create());
    }

    private static int flags() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }

    private PackageInfo installed() throws PackageManager.NameNotFoundException {
        return activity.getPackageManager().getPackageInfo(activity.getPackageName(), flags());
    }

    private static Signature[] signers(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? (info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners()) : info.signatures;
    }

    private void verify(File file, ReleasePolicy release) throws Exception {
        PackageInfo current = installed();
        PackageInfo next = activity.getPackageManager().getPackageArchiveInfo(file.getPath(),flags());
        if (next == null || !current.packageName.equals(next.packageName) ||
                next.versionCode != release.code || next.versionCode <= current.versionCode ||
                (Build.VERSION.SDK_INT >= 28 && next.getLongVersionCode() != release.code) ||
                !(release.version.equals(next.versionName) || (next.versionName != null &&
                    next.versionName.startsWith(release.version + "+dsh.")))) throw new SecurityException();
        Signature[] old = signers(current);
        if (old == null || old.length == 0 || !Arrays.equals(old, signers(next))) throw new SecurityException();
    }

    private void download(ReleasePolicy release) {
        busy = true;
        cancelled = false;
        ProgressDialog progress = new ProgressDialog(activity);
        progress.setProgressStyle(ProgressDialog.STYLE_HORIZONTAL);
        progress.setMax(100);
        progress.setTitle("正在下载 " + release.version);
        progress.setCanceledOnTouchOutside(false);
        progress.setButton(DialogInterface.BUTTON_NEGATIVE, "取消", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int i) { cancelled = true; }
            });
        progress.setOnCancelListener(new DialogInterface.OnCancelListener() {
            public void onCancel(DialogInterface d) { cancelled = true; }
        });
        show(progress);
        io.execute(new Runnable() { public void run() {
            File tmp = null;
            try {
                File dir = activity.getCacheDir();
                File result = new File(dir,"deephand-" + release.hash + ".apk");
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) {
                    if (UpdateProvider.valid(f.getName()) && !f.equals(result)) f.delete();
                }
                if (dir.getUsableSpace() < release.size + 16777216) throw new IOException();
                tmp = File.createTempFile("split-", ".apk",dir);
                MessageDigest sha = MessageDigest.getInstance("SHA-256");
                HttpURLConnection c = open(release.url);
                long total = 0;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buffer = new byte[65536];
                    int last = -1;
                    for (int n; (n=in.read(buffer))!=-1;) {
                        if (cancelled) throw new InterruptedIOException();
                        total += n;
                        if (total > release.size) throw new SecurityException();
                        out.write(buffer,0,n);
                        sha.update(buffer,0,n);
                        int now = (int)(100*total/release.size);
                        if (now != last) {
                            last = now;
                            ui.post(new Runnable() { public void run() { if (progress.isShowing()) progress.setProgress(now); }});
                        }
                    }
                } finally { c.disconnect(); }
                ui.post(new Runnable() { public void run() { progress.setTitle("正在校验安装包"); }});
                if (total != release.size || !release.hash.equals(ReleasePolicy.hex(sha.digest()))) throw new SecurityException();
                verify(tmp,release);
                if (cancelled || !tmp.renameTo(result)) throw new IOException();
                ui.post(new Runnable() { public void run() {
                    busy = false;
                    progress.dismiss();
                    if (cancelled) return;
                    apk = result;
                    if (active) ready(release); else downloaded = release;
                }});
            } catch (Exception e) {
                ui.post(new Runnable() { public void run() {
                    busy = false;
                    progress.dismiss();
                    if (!cancelled) message("未能更新", e instanceof SecurityException ?
                        "文件、版本或签名校验失败，已拒绝安装。" : "请检查网络和可用存储空间，再重新下载。");
                }});
            } finally { if (tmp != null) tmp.delete(); }
        }});
    }

    private boolean allowed() {
        return Build.VERSION.SDK_INT < 26 || activity.getPackageManager().canRequestPackageInstalls();
    }

    private void ready(ReleasePolicy release) {
        boolean ok = allowed();
        show(new AlertDialog.Builder(activity).setTitle("已校验 deephand " + release.version)
            .setMessage(ok ? "继续后由 Android 确认安装。" : "请允许 deephand 安装应用，返回后由 Android 确认安装。")
            .setNegativeButton("稍后",null)
            .setPositiveButton(ok ? "继续安装" : "去授权",new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int i) { install(release); }
            }).create());
    }

    private void install(ReleasePolicy release) {
        try {
            if (!apk.isFile() || apk.length() != release.size) throw new IOException();
            if (!allowed()) {
                permission = release;
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())));
                return;
            }
            Intent intent = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(UpdateProvider.uriFor(apk),"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(intent);
        } catch (Exception e) {
            permission = null;
            message("无法启动安装","请检查系统安装权限或重新下载。");
        }
    }
}
