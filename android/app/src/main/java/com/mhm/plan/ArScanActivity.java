package com.mhm.plan;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.opengl.Matrix;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Camera;
import com.google.ar.core.Config;
import com.google.ar.core.Coordinates2d;
import com.google.ar.core.Frame;
import com.google.ar.core.HitResult;
import com.google.ar.core.Plane;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.Trackable;
import com.google.ar.core.TrackingState;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * ARCore room scanner: aim the cross at each floor corner and press "add corner";
 * optionally aim at the top of a wall to measure the ceiling height. Returns corners (x,z in metres) + height.
 */
public class ArScanActivity extends AppCompatActivity implements GLSurfaceView.Renderer {
    private GLSurfaceView surface;
    private Session session;
    private boolean installRequested = false;
    private TextView status, info;
    private boolean ar, measure;
    private volatile float mW = Float.NaN, mH = Float.NaN, mD = Float.NaN;

    // shared with the GL thread
    private final List<float[]> pts = new ArrayList<>();
    private volatile boolean wantAdd = false, wantHeight = false;
    private volatile float floorY = Float.NaN, height = Float.NaN;
    private volatile float[] aim = null; // live point under the cross on the floor
    private int viewW = 1, viewH = 1, frames = 0;

    // GL objects
    private int camTex = -1, bgProg, lineProg;
    private FloatBuffer quad, quadTex;
    private final float[] proj = new float[16], view = new float[16], mvp = new float[16];

    private String tr(String a, String e) { return ar ? a : e; }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        ar = !"en".equals(getIntent().getStringExtra("lang"));
        measure = "measure".equals(getIntent().getStringExtra("mode"));
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout root = new FrameLayout(this);
        surface = new GLSurfaceView(this);
        surface.setPreserveEGLContextOnPause(true);
        surface.setEGLContextClientVersion(2);
        surface.setEGLConfigChooser(8, 8, 8, 8, 16, 0);
        surface.setRenderer(this);
        surface.setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);
        root.addView(surface, new FrameLayout.LayoutParams(-1, -1));

        TextView cross = new TextView(this);
        cross.setText("+"); cross.setTextColor(Color.WHITE); cross.setTextSize(42); cross.setShadowLayer(6, 0, 0, Color.BLACK);
        root.addView(cross, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));

        LinearLayout top = new LinearLayout(this); top.setOrientation(LinearLayout.VERTICAL); top.setPadding(24, 48, 24, 16);
        top.setBackgroundColor(0x99000000);
        status = new TextView(this); status.setTextColor(Color.WHITE); status.setTextSize(15); status.setTypeface(Typeface.DEFAULT_BOLD);
        info = new TextView(this); info.setTextColor(0xFFFDE68A); info.setTextSize(14);
        top.addView(status); top.addView(info);
        root.addView(top, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        LinearLayout bar = new LinearLayout(this); bar.setOrientation(LinearLayout.HORIZONTAL); bar.setPadding(12, 12, 12, 36);
        bar.setBackgroundColor(0x99000000); bar.setGravity(Gravity.CENTER);
        bar.addView(btn(tr("✕ إلغاء", "✕ Cancel"), 0xFF475569, v -> { setResult(Activity.RESULT_CANCELED); finish(); }));
        bar.addView(btn("↶", 0xFF475569, v -> { synchronized (pts) { if (!pts.isEmpty()) pts.remove(pts.size() - 1); if (pts.isEmpty()) floorY = Float.NaN; } refresh(); }));
        if (measure) {
            bar.addView(btn(tr("➕ نقطة", "➕ Point"), 0xFF0F766E, v -> wantAdd = true));
            bar.addView(btn(tr("= عرض", "= W"), 0xFF0369A1, v -> { mW = lastSeg(); refresh(); }));
            bar.addView(btn(tr("= ارتفاع", "= H"), 0xFF0369A1, v -> { mH = lastSeg(); refresh(); }));
            bar.addView(btn(tr("= عمق", "= D"), 0xFF0369A1, v -> { mD = lastSeg(); refresh(); }));
        } else {
            bar.addView(btn(tr("📏 الارتفاع", "📏 Height"), 0xFF0369A1, v -> wantHeight = true));
            bar.addView(btn(tr("➕ زاوية", "➕ Corner"), 0xFF0F766E, v -> wantAdd = true));
        }
        bar.addView(btn(tr("✓ إنهاء", "✓ Done"), 0xFF16A34A, v -> done()));
        root.addView(bar, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
        setContentView(root);
        refresh();
    }

    private Button btn(String label, int color, View.OnClickListener l) {
        Button b = new Button(this); b.setText(label); b.setTextColor(Color.WHITE); b.setAllCaps(false); b.setTextSize(13);
        GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(28); b.setBackground(g);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); lp.setMargins(6, 0, 6, 0);
        b.setLayoutParams(lp); b.setOnClickListener(l); return b;
    }

    private void refresh() {
        if (measure) { runOnUiThread(() -> {
            int n; float seg = lastSeg(); float[] a = aim; double live = 0;
            synchronized (pts) { n = pts.size(); if (a != null && n > 0) live = dist3(pts.get(n - 1), a); }
            status.setText(n == 0 ? tr("ضع العلامة + على طرف قطعة الأثاث واضغط «نقطة»، ثم على الطرف الآخر", "Put + on one edge of the furniture and press Point, then on the other edge")
                : tr("آخر قياس: ", "Last: ") + cm(seg) + " cm" + (live > 0 ? tr("   الحالي: ", "   Now: ") + String.format(Locale.US, "%.0f cm", live * 100) : ""));
            info.setText(tr("عرض ", "W ") + cm(mW) + "   " + tr("ارتفاع ", "H ") + cm(mH) + "   " + tr("عمق ", "D ") + cm(mD) + " cm");
        }); return; }
        runOnUiThread(() -> {
            int n; double per = 0, last = 0;
            synchronized (pts) {
                n = pts.size();
                for (int i = 1; i < n; i++) per += dist(pts.get(i - 1), pts.get(i));
                if (n > 1) last = dist(pts.get(n - 2), pts.get(n - 1));
            }
            float[] a = aim; double live = 0;
            synchronized (pts) { if (a != null && n > 0) live = dist(pts.get(n - 1), a); }
            if (n == 0) status.setText(tr("وجّه الكاميرا للأرض وحرّكها ببطء حتى تتعرف عليها، ثم ضع العلامة + على أول زاوية واضغط «زاوية»",
                    "Point at the floor and move slowly until it is detected, then put + on the first corner and press Corner"));
            else status.setText(tr("الزوايا: ", "Corners: ") + n + tr(" — انتقل للزاوية التالية", " — move to the next corner"));
            StringBuilder s = new StringBuilder();
            if (n > 1) s.append(tr("آخر ضلع: ", "Last side: ")).append(String.format(Locale.US, "%.0f cm", last * 100)).append("   ");
            if (live > 0) s.append(tr("الحالي: ", "Now: ")).append(String.format(Locale.US, "%.0f cm", live * 100)).append("   ");
            if (n > 2) s.append(tr("المحيط: ", "Perimeter: ")).append(String.format(Locale.US, "%.2f m", per / 1)).append("   ");
            if (!Float.isNaN(height)) s.append(tr("الارتفاع: ", "Height: ")).append(String.format(Locale.US, "%.0f cm", height * 100));
            info.setText(s.toString());
        });
    }

    private static double dist(float[] a, float[] b) { return Math.hypot(a[0] - b[0], a[2] - b[2]); }
    private static double dist3(float[] a, float[] b) { double dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2]; return Math.sqrt(dx * dx + dy * dy + dz * dz); }
    private float lastSeg() { synchronized (pts) { int n = pts.size(); return n > 1 ? (float) dist3(pts.get(n - 2), pts.get(n - 1)) : Float.NaN; } }
    private static String cm(float m) { return Float.isNaN(m) ? "—" : String.format(Locale.US, "%.0f", m * 100); }

    private void done() {
        try {
            if (measure) {
                JSONObject res = new JSONObject();
                if (!Float.isNaN(mW)) res.put("w", mW); if (!Float.isNaN(mH)) res.put("h", mH); if (!Float.isNaN(mD)) res.put("d", mD);
                Intent i = new Intent(); i.putExtra("json", res.toString()); setResult(Activity.RESULT_OK, i); finish(); return;
            }
            JSONArray arr = new JSONArray();
            synchronized (pts) {
                if (pts.size() < 3) { status.setText(tr("تحتاج 3 زوايا على الأقل", "At least 3 corners needed")); return; }
                for (float[] p : pts) { JSONObject o = new JSONObject(); o.put("x", p[0]); o.put("z", p[2]); arr.put(o); }
            }
            JSONObject res = new JSONObject(); res.put("points", arr);
            if (!Float.isNaN(height)) res.put("height", height);
            Intent i = new Intent(); i.putExtra("json", res.toString()); setResult(Activity.RESULT_OK, i);
        } catch (Exception e) { setResult(Activity.RESULT_CANCELED); }
        finish();
    }

    private void fail(String msg) { Intent i = new Intent(); i.putExtra("error", msg); setResult(Activity.RESULT_CANCELED, i); finish(); }

    @Override
    protected void onResume() {
        super.onResume();
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.CAMERA}, 7); return;
        }
        if (session == null) {
            try {
                if (ArCoreApk.getInstance().requestInstall(this, !installRequested) == ArCoreApk.InstallStatus.INSTALL_REQUESTED) { installRequested = true; return; }
                session = new Session(this);
                Config c = new Config(session);
                c.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL);
                c.setFocusMode(Config.FocusMode.AUTO);
                c.setUpdateMode(Config.UpdateMode.LATEST_CAMERA_IMAGE);
                if (measure && session.isDepthModeSupported(Config.DepthMode.AUTOMATIC)) c.setDepthMode(Config.DepthMode.AUTOMATIC);
                session.configure(c);
            } catch (Exception e) { fail(tr("هذا الجهاز لا يدعم ARCore: ", "ARCore not available: ") + e.getClass().getSimpleName()); return; }
        }
        try { session.resume(); } catch (Exception e) { fail("camera: " + e.getMessage()); return; }
        surface.onResume();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        super.onRequestPermissionsResult(code, p, r);
        if (r.length == 0 || r[0] != PackageManager.PERMISSION_GRANTED) fail(tr("يلزم إذن الكاميرا", "Camera permission needed"));
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (session != null) { surface.onPause(); session.pause(); }
    }

    @Override
    protected void onDestroy() { if (session != null) { session.close(); session = null; } super.onDestroy(); }

    // ---------------- GL ----------------
    private static int shader(int type, String src) { int s = GLES20.glCreateShader(type); GLES20.glShaderSource(s, src); GLES20.glCompileShader(s); return s; }
    private static int program(String vs, String fs) { int p = GLES20.glCreateProgram(); GLES20.glAttachShader(p, shader(GLES20.GL_VERTEX_SHADER, vs)); GLES20.glAttachShader(p, shader(GLES20.GL_FRAGMENT_SHADER, fs)); GLES20.glLinkProgram(p); return p; }
    private static FloatBuffer buf(int n) { return ByteBuffer.allocateDirect(n * 4).order(ByteOrder.nativeOrder()).asFloatBuffer(); }

    @Override
    public void onSurfaceCreated(GL10 gl, EGLConfig cfg) {
        GLES20.glClearColor(0f, 0f, 0f, 1f);
        int[] t = new int[1]; GLES20.glGenTextures(1, t, 0); camTex = t[0];
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        bgProg = program("attribute vec4 a_Pos; attribute vec2 a_Tex; varying vec2 v_Tex; void main(){ gl_Position = a_Pos; v_Tex = a_Tex; }",
                "#extension GL_OES_EGL_image_external : require\nprecision mediump float; varying vec2 v_Tex; uniform samplerExternalOES s_Tex; void main(){ gl_FragColor = texture2D(s_Tex, v_Tex); }");
        lineProg = program("uniform mat4 u_Mvp; attribute vec4 a_Pos; uniform float u_Size; void main(){ gl_Position = u_Mvp * a_Pos; gl_PointSize = u_Size; }",
                "precision mediump float; uniform vec4 u_Color; void main(){ gl_FragColor = u_Color; }");
        quad = buf(8); quad.put(new float[]{-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f}).position(0);
        quadTex = buf(8);
        if (session != null) session.setCameraTextureName(camTex);
    }

    @Override
    public void onSurfaceChanged(GL10 gl, int w, int h) {
        viewW = w; viewH = h; GLES20.glViewport(0, 0, w, h);
        if (session != null) session.setDisplayGeometry(getWindowManager().getDefaultDisplay().getRotation(), w, h);
    }

    @Override
    public void onDrawFrame(GL10 gl) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);
        if (session == null) return;
        try {
            session.setCameraTextureName(camTex);
            session.setDisplayGeometry(getWindowManager().getDefaultDisplay().getRotation(), viewW, viewH);
            Frame frame = session.update();
            drawBackground(frame);
            Camera cam = frame.getCamera();
            if (cam.getTrackingState() != TrackingState.TRACKING) { aim = null; return; }
            cam.getProjectionMatrix(proj, 0, 0.05f, 100f); cam.getViewMatrix(view, 0); Matrix.multiplyMM(mvp, 0, proj, 0, view, 0);

            // where the cross points: a detected floor plane, or (once the floor height is known) the floor level itself
            float[] hit = null, anyHit = null;
            for (HitResult h : frame.hitTest(viewW / 2f, viewH / 2f)) {
                Trackable tk = h.getTrackable();
                if (tk instanceof Plane && ((Plane) tk).isPoseInPolygon(h.getHitPose())) {
                    float[] p = h.getHitPose().getTranslation();
                    if (anyHit == null) anyHit = p;
                    if (((Plane) tk).getType() == Plane.Type.HORIZONTAL_UPWARD_FACING && hit == null) hit = p;
                }
            }
            if (!Float.isNaN(floorY)) {
                Pose cp = cam.getDisplayOrientedPose(); float[] o = cp.getTranslation(), z = cp.getZAxis();
                float dx = -z[0], dy = -z[1], dz = -z[2];
                if (dy < -0.05f) { float tt = (floorY - o[1]) / dy; hit = new float[]{o[0] + dx * tt, floorY, o[2] + dz * tt}; }
            }
            if (measure) { // any surface: planes, feature points
                float[] m = null;
                for (HitResult h : frame.hitTest(viewW / 2f, viewH / 2f)) { m = h.getHitPose().getTranslation(); break; }
                aim = m;
                if (wantAdd) { wantAdd = false; if (m != null) synchronized (pts) { pts.add(m); } else runOnUiThread(() -> status.setText(tr("لا يوجد سطح تحت العلامة — حرّك الجوال ببطء", "No surface under the cross — move slowly"))); refresh(); }
                drawPoints(); if (++frames % 8 == 0) refresh(); return;
            }
            aim = hit;
            if (wantAdd) {
                wantAdd = false;
                if (hit != null) { synchronized (pts) { if (Float.isNaN(floorY)) floorY = hit[1]; pts.add(new float[]{hit[0], floorY, hit[2]}); } }
                else runOnUiThread(() -> status.setText(tr("لم أجد الأرض تحت العلامة — حرّك الجوال ببطء", "No floor under the cross — move the phone slowly")));
            }
            if (wantHeight) {
                wantHeight = false;
                if (anyHit != null && !Float.isNaN(floorY) && anyHit[1] - floorY > 1.5f) height = anyHit[1] - floorY;
                else runOnUiThread(() -> status.setText(tr("ضع العلامة على أعلى الجدار (عند السقف) بعد تحديد زاوية أرضية", "Aim at the top of a wall (at the ceiling) after marking a floor corner")));
            }
            drawPoints();
            if (++frames % 8 == 0) refresh();
        } catch (Throwable e) { /* keep rendering */ }
    }

    private void drawBackground(Frame frame) {
        if (frame.hasDisplayGeometryChanged()) { quad.position(0); quadTex.position(0); frame.transformCoordinates2d(Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES, quad, Coordinates2d.TEXTURE_NORMALIZED, quadTex); }
        if (frame.getTimestamp() == 0) return;
        GLES20.glDisable(GLES20.GL_DEPTH_TEST); GLES20.glDepthMask(false);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0); GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
        GLES20.glUseProgram(bgProg);
        int aPos = GLES20.glGetAttribLocation(bgProg, "a_Pos"), aTex = GLES20.glGetAttribLocation(bgProg, "a_Tex");
        quad.position(0); quadTex.position(0);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, quad); GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 0, quadTex);
        GLES20.glEnableVertexAttribArray(aPos); GLES20.glEnableVertexAttribArray(aTex);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        GLES20.glDisableVertexAttribArray(aPos); GLES20.glDisableVertexAttribArray(aTex);
        GLES20.glDepthMask(true); GLES20.glEnable(GLES20.GL_DEPTH_TEST);
    }

    private void drawPoints() {
        List<float[]> list = new ArrayList<>();
        synchronized (pts) { list.addAll(pts); }
        float[] a = aim;
        int n = list.size() + (a != null ? 1 : 0); if (n == 0) return;
        FloatBuffer v = buf(n * 3);
        for (float[] p : list) v.put(p[0]).put(p[1] + 0.005f).put(p[2]);
        if (a != null) v.put(a[0]).put(a[1] + 0.005f).put(a[2]);
        GLES20.glDisable(GLES20.GL_DEPTH_TEST);
        GLES20.glUseProgram(lineProg);
        int aPos = GLES20.glGetAttribLocation(lineProg, "a_Pos"), uM = GLES20.glGetUniformLocation(lineProg, "u_Mvp"), uC = GLES20.glGetUniformLocation(lineProg, "u_Color"), uS = GLES20.glGetUniformLocation(lineProg, "u_Size");
        GLES20.glUniformMatrix4fv(uM, 1, false, mvp, 0);
        v.position(0); GLES20.glVertexAttribPointer(aPos, 3, GLES20.GL_FLOAT, false, 0, v); GLES20.glEnableVertexAttribArray(aPos);
        GLES20.glLineWidth(8f);
        if (n > 1) { GLES20.glUniform4f(uC, 0.08f, 0.72f, 0.65f, 1f); GLES20.glDrawArrays(GLES20.GL_LINE_STRIP, 0, n); }
        if (list.size() > 2 && !measure) { // closing side, dimmer
            FloatBuffer c = buf(6); float[] f = list.get(0), l = list.get(list.size() - 1);
            c.put(l[0]).put(l[1] + 0.005f).put(l[2]).put(f[0]).put(f[1] + 0.005f).put(f[2]).position(0);
            GLES20.glVertexAttribPointer(aPos, 3, GLES20.GL_FLOAT, false, 0, c); GLES20.glUniform4f(uC, 0.99f, 0.83f, 0.30f, 0.8f); GLES20.glDrawArrays(GLES20.GL_LINES, 0, 2);
            v.position(0); GLES20.glVertexAttribPointer(aPos, 3, GLES20.GL_FLOAT, false, 0, v);
        }
        GLES20.glUniform1f(uS, 34f); GLES20.glUniform4f(uC, 1f, 1f, 1f, 1f); GLES20.glDrawArrays(GLES20.GL_POINTS, 0, list.size());
        if (a != null) { GLES20.glUniform1f(uS, 22f); GLES20.glUniform4f(uC, 0.99f, 0.83f, 0.30f, 1f); GLES20.glDrawArrays(GLES20.GL_POINTS, list.size(), 1); }
        GLES20.glDisableVertexAttribArray(aPos);
        GLES20.glEnable(GLES20.GL_DEPTH_TEST);
    }
}
