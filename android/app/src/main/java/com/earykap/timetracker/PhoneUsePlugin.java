package com.earykap.timetracker;

import android.Manifest;
import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * FR-13.5, FR-13.6: when the phone was locked and unlocked, for working out the night's sleep.
 * Reads Android's usage events, which needs Usage access: a special permission the user turns
 * on in Settings. Nothing is stored here; the app reads the events when it needs them.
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
