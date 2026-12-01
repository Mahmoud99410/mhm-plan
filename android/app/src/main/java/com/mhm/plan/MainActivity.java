package com.mhm.plan;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ArScanPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
