package com.earykap.timetracker;

import android.Manifest;
import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import android.app.usage.UsageStats;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONException;

/**
 * FR-13.5, FR-13.6, FR-14: when the phone was locked and unlocked, for working out the night's
 * sleep, and when apps were on screen. Reads Android's usage events, which needs Usage access: a
 * special permission the user turns on in Settings. Nothing is stored here; the app reads the
 * events when it needs them.
 */
@CapacitorPlugin(name = "PhoneUse")
public class PhoneUsePlugin extends Plugin {

    @PluginMethod
    public void isAllowed(PluginCall call) {
        JSObject result = new JSObject();
        result.put("allowed", hasUsageAccess());
        call.resolve(result);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        // Some versions open this app's own switch when given its package; others only have the list.
        intent.setData(Uri.fromParts("package", context.getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(intent);
        } catch (ActivityNotFoundException e) {
            intent.setData(null);
            try {
                context.startActivity(intent);
            } catch (ActivityNotFoundException e2) {
                call.reject("Usage access settings not found");
                return;
            }
        }
        call.resolve();
    }

    /** Screen and lock screen events between `from` and `to` (epoch ms), in time order. */
    @PluginMethod
    public void screenEvents(PluginCall call) {
        long from = call.getData().optLong("from", -1);
        long to = call.getData().optLong("to", -1);
        if (from < 0 || to < from) {
            call.reject("from and to are required");
            return;
        }

        JSArray events = new JSArray();
        // Screen and lock screen events were added in Android 9.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && hasUsageAccess()) {
            UsageStatsManager usage = (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
            UsageEvents found = usage.queryEvents(from, to);
            UsageEvents.Event event = new UsageEvents.Event();
            while (found.hasNextEvent()) {
                found.getNextEvent(event);
                String kind = kindOf(event.getEventType());
                if (kind == null) continue;
                JSObject item = new JSObject();
                item.put("at", event.getTimeStamp());
                item.put("kind", kind);
                events.put(item);
            }
        }

        JSObject result = new JSObject();
        result.put("events", events);
        call.resolve(result);
    }

    /**
     * FR-14.2: apps with an icon in the launcher, except this one and the home screen, for choosing
     * which to track. Each with its minutes on screen since `since` (epoch ms), most used first.
     */
    @PluginMethod
    public void listApps(PluginCall call) {
        long since = call.getData().optLong("since", System.currentTimeMillis() - 7L * 24 * 60 * 60 * 1000);
        PackageManager pm = getContext().getPackageManager();
        Map<String, UsageStats> stats = null;
        if (hasUsageAccess()) {
            UsageStatsManager usage = (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
            stats = usage.queryAndAggregateUsageStats(since, System.currentTimeMillis());
        }
        JSArray apps = new JSArray();
        for (String pkg : launchable(pm)) {
            UsageStats used = stats == null ? null : stats.get(pkg);
            JSObject app = new JSObject();
            app.put("id", pkg);
            app.put("name", labelOf(pm, pkg));
            app.put("recentMin", used == null ? 0 : used.getTotalTimeInForeground() / 60000);
            apps.put(app);
        }
        JSObject result = new JSObject();
        result.put("apps", apps);
        call.resolve(result);
    }

    /**
     * FR-14.1: when apps' screens came to the front and left it, from `from` to `to` (epoch ms).
     * `apps` lists the packages to include; without it, every app listApps would list. Also
     * returns each app's name, and `earliest`: the time of the first event of any kind, which
     * shows how far back Android still has its records.
     */
    @PluginMethod
    public void appEvents(PluginCall call) {
        long from = call.getData().optLong("from", -1);
        long to = call.getData().optLong("to", -1);
        if (from < 0 || to < from) {
            call.reject("from and to are required");
            return;
        }
        PackageManager pm = getContext().getPackageManager();
        Set<String> wanted;
        JSArray only = call.getArray("apps", null);
        if (only != null) {
            try {
                List<String> list = only.toList();
                wanted = new HashSet<>(list);
            } catch (JSONException e) {
                call.reject("apps must be a list of package names");
                return;
            }
        } else {
            wanted = launchable(pm);
        }

        JSArray events = new JSArray();
        JSObject names = new JSObject();
        long earliest = -1;
        if (hasUsageAccess()) {
            UsageStatsManager usage = (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
            UsageEvents found = usage.queryEvents(from, to);
            UsageEvents.Event event = new UsageEvents.Event();
            while (found.hasNextEvent()) {
                found.getNextEvent(event);
                if (earliest < 0) earliest = event.getTimeStamp();
                int type = event.getEventType();
                String kind = type == UsageEvents.Event.ACTIVITY_RESUMED
                    ? "start"
                    : type == UsageEvents.Event.ACTIVITY_PAUSED ? "stop" : null;
                String pkg = event.getPackageName();
                if (kind == null || !wanted.contains(pkg)) continue;
                JSObject item = new JSObject();
                item.put("at", event.getTimeStamp());
                item.put("app", pkg);
                item.put("kind", kind);
                item.put("activity", event.getClassName() == null ? "" : event.getClassName());
                events.put(item);
                if (!names.has(pkg)) names.put(pkg, labelOf(pm, pkg));
            }
        }

        JSObject result = new JSObject();
        result.put("events", events);
        result.put("names", names);
        result.put("earliest", earliest < 0 ? null : earliest);
        call.resolve(result);
    }

    /** Packages with a launcher icon, without this app and the home screen (where the phone sits between apps). */
    private Set<String> launchable(PackageManager pm) {
        Set<String> pkgs = new HashSet<>();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo info : pm.queryIntentActivities(launcher, 0)) pkgs.add(info.activityInfo.packageName);
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        for (ResolveInfo info : pm.queryIntentActivities(home, 0)) pkgs.remove(info.activityInfo.packageName);
        pkgs.remove(getContext().getPackageName());
        return pkgs;
    }

    private static String labelOf(PackageManager pm, String pkg) {
        try {
            return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            return pkg;
        }
    }

    private static String kindOf(int type) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null;
        switch (type) {
            case UsageEvents.Event.KEYGUARD_HIDDEN:
                return "unlock";
            case UsageEvents.Event.KEYGUARD_SHOWN:
                return "lock";
            case UsageEvents.Event.SCREEN_INTERACTIVE:
                return "on";
            case UsageEvents.Event.SCREEN_NON_INTERACTIVE:
                return "off";
            default:
                return null;
        }
    }

    private boolean hasUsageAccess() {
        Context context = getContext();
        AppOpsManager ops = (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
        int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            ? ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName())
            : ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName());
        if (mode == AppOpsManager.MODE_DEFAULT) {
            return context.checkCallingOrSelfPermission(Manifest.permission.PACKAGE_USAGE_STATS) == PackageManager.PERMISSION_GRANTED;
        }
        return mode == AppOpsManager.MODE_ALLOWED;
    }
}
