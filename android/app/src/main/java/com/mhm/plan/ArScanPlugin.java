package com.mhm.plan;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.ar.core.ArCoreApk;

/** Opens the ARCore room scanner and returns the floor corners (metres) and the ceiling height. */
@CapacitorPlugin(name = "ArScan")
public class ArScanPlugin extends Plugin {

    @PluginMethod
    public void available(PluginCall call) {
        JSObject o = new JSObject();
        try {
            ArCoreApk.Availability a = ArCoreApk.getInstance().checkAvailability(getContext());
            o.put("supported", a.isSupported() || a.isTransient());
            o.put("state", a.name());
        } catch (Exception e) {
            o.put("supported", false);
            o.put("state", e.getMessage());
        }
        call.resolve(o);
    }

    @PluginMethod
    public void scan(PluginCall call) {
        Intent i = new Intent(getContext(), ArScanActivity.class);
        i.putExtra("lang", call.getString("lang", "ar"));
        startActivityForResult(call, i, "scanResult");
    }

    @PluginMethod
    public void measure(PluginCall call) {
        Intent i = new Intent(getContext(), ArScanActivity.class);
        i.putExtra("lang", call.getString("lang", "ar"));
        i.putExtra("mode", "measure");
        startActivityForResult(call, i, "scanResult");
    }

    @ActivityCallback
    private void scanResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            String err = result.getData() != null ? result.getData().getStringExtra("error") : null;
            call.reject(err != null ? err : "cancelled");
            return;
        }
        try {
            call.resolve(new JSObject(result.getData().getStringExtra("json")));
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }
}
