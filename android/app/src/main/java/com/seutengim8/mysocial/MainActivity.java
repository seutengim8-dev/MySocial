package com.seutengim8.mysocial;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(MySocialScreenCapturePlugin.class);
        registerPlugin(MySocialUpdaterPlugin.class);
        registerPlugin(MySocialNearbyPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
