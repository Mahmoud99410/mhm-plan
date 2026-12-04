package com.mhm.plan;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Lets the user pick any folder (phone storage, SD card, USB, Drive…) and writes files into it. */
@CapacitorPlugin(name = "Folder")
public class FolderPlugin extends Plugin {

    @PluginMethod
    public void pick(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, i, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) { call.reject("cancelled"); return; }
        Uri uri = result.getData().getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception ignored) { }
        DocumentFile d = DocumentFile.fromTreeUri(getContext(), uri);
        JSObject o = new JSObject();
        o.put("uri", uri.toString());
        o.put("name", d != null && d.getName() != null ? d.getName() : uri.getLastPathSegment());
        o.put("path", uri.getLastPathSegment());
        call.resolve(o);
    }

    @PluginMethod
    public void write(PluginCall call) {
        String u = call.getString("uri"), name = call.getString("name"), text = call.getString("text"), b64 = call.getString("base64"), mime = call.getString("mime", "application/json");
        if (u == null || name == null) { call.reject("missing"); return; }
        try {
            DocumentFile dir = DocumentFile.fromTreeUri(getContext(), Uri.parse(u));
            if (dir == null || !dir.canWrite()) { call.reject("no access to the folder — choose it again"); return; }
            String sub = call.getString("sub", "");
            if (sub != null && !sub.isEmpty()) { DocumentFile s = dir.findFile(sub); if (s == null || !s.isDirectory()) s = dir.createDirectory(sub); if (s != null) dir = s; }
            DocumentFile f = dir.findFile(name);
            if (f == null) f = dir.createFile(mime, name);
            if (f == null) { call.reject("cannot create file"); return; }
            OutputStream os0; try { os0 = getContext().getContentResolver().openOutputStream(f.getUri(), "wt"); } catch (Exception e) { os0 = getContext().getContentResolver().openOutputStream(f.getUri(), "w"); }
            try (OutputStream os = os0) {
                if (os == null) throw new Exception("cannot open file");
                os.write(b64 != null ? Base64.decode(b64, Base64.DEFAULT) : (text == null ? "" : text).getBytes(StandardCharsets.UTF_8));
            }
            JSObject o = new JSObject(); o.put("ok", true); o.put("name", f.getName()); call.resolve(o);
        } catch (Exception e) { call.reject(e.getMessage() == null ? "write failed" : e.getMessage()); }
    }
}
