package com.dsh.android;

import java.net.URL;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class ReleasePolicy {
    static final String REPO = "heenljy/dsh-android";
    static final String FEED = "https://api.github.com/repos/" + REPO + "/releases?per_page=30";
    private static final Pattern TAG = Pattern.compile("v([1-9][0-9]{0,3})\\.(0|[1-9][0-9]?)\\.(0|[1-9][0-9]?)");
    final String version, url, hash;
    final int code;
    final long size;

    static int code(String tag) {
        Matcher m = TAG.matcher(tag);
        if (!m.matches()) return -1;
        return Integer.parseInt(m.group(1))*10000 + Integer.parseInt(m.group(2))*100 + Integer.parseInt(m.group(3));
    }

    static String name(String tag) { return "DSH-Android-" + tag + "-deephand.apk"; }

    ReleasePolicy(String tag, String asset, long bytes, String digest, String link) {
        code = code(tag);
        if (code < 0 || !asset.equals(name(tag)) || bytes <= 0 || bytes > 1024L*1024*1024
                || !digest.matches("sha256:[0-9a-fA-F]{64}")
                || !link.equals("https://github.com/" + REPO + "/releases/download/" + tag + "/" + asset))
            throw new IllegalArgumentException("发布文件或 SHA-256 信息无效");
        version = tag.substring(1);
        hash = digest.substring(7).toLowerCase(Locale.ROOT);
        url = link;
        size = bytes;
    }

    static boolean trusted(URL u) {
        String host = u.getHost();
        return "https".equals(u.getProtocol()) && u.getUserInfo() == null
            && (u.getPort() == -1 || u.getPort() == 443)
            && ("github.com".equals(host) || "release-assets.githubusercontent.com".equals(host)
                || "objects.githubusercontent.com".equals(host) || "api.github.com".equals(host));
    }

    static String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder();
        for (byte b : bytes) s.append(String.format(Locale.ROOT, "%02x", b & 255));
        return s.toString();
    }
}

