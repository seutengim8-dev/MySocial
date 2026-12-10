package com.seutengim8.mysocial;

import android.Manifest;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.AdvertisingOptions;
import com.google.android.gms.nearby.connection.ConnectionInfo;
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback;
import com.google.android.gms.nearby.connection.ConnectionResolution;
import com.google.android.gms.nearby.connection.ConnectionsClient;
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo;
import com.google.android.gms.nearby.connection.DiscoveryOptions;
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback;
import com.google.android.gms.nearby.connection.Payload;
import com.google.android.gms.nearby.connection.PayloadCallback;
import com.google.android.gms.nearby.connection.PayloadTransferUpdate;
import com.google.android.gms.nearby.connection.Strategy;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@CapacitorPlugin(
    name = "MySocialNearby",
    permissions = {
        @Permission(
            alias = "nearbyApi33",
            strings = {
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_ADVERTISE,
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.NEARBY_WIFI_DEVICES
            }
        ),
        @Permission(
            alias = "nearbyApi31",
            strings = {
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_ADVERTISE,
                Manifest.permission.BLUETOOTH_CONNECT
            }
        ),
        @Permission(
            alias = "nearbyLegacy",
            strings = { Manifest.permission.ACCESS_FINE_LOCATION }
        )
    }
)
public class MySocialNearbyPlugin extends Plugin {
    private static final String SERVICE_ID = "com.seutengim8.mysocial.nearby";
    private static final String PREFIX = "MS";
    private static final int MAX_PENDING = 300;

    private ConnectionsClient client;
    private boolean running = false;
    private String selfDeviceId = "";
    private String selfName = "";

    private final Map<String, Peer> peers = new LinkedHashMap<>();
    private final List<JSObject> pending = new ArrayList<>();

    private static final class Peer {
        final String endpointId;
        final String deviceId;
        String name;
        boolean connected;

        Peer(String endpointId, String deviceId, String name, boolean connected) {
            this.endpointId = endpointId;
            this.deviceId = deviceId;
            this.name = name;
            this.connected = connected;
        }
    }

    private ConnectionsClient client() {
        if (client == null) {
            client = Nearby.getConnectionsClient(getContext().getApplicationContext());
        }
        return client;
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (running) {
            call.resolve(state());
            return;
        }
        int availability = GoogleApiAvailability.getInstance()
            .isGooglePlayServicesAvailable(getContext().getApplicationContext());
        if (availability != ConnectionResult.SUCCESS) {
            call.reject("Google Play 서비스를 설치하거나 업데이트해 줘.");
            return;
        }
        String alias = aliasForSdk();
        if (getPermissionState(alias) != PermissionState.GRANTED) {
            requestPermissionForAlias(alias, call, "onNearbyPermission");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    public void onNearbyPermission(PluginCall call) {
        String alias = aliasForSdk();
        if (getPermissionState(alias) != PermissionState.GRANTED) {
            call.reject("근거리 통신 권한(블루투스/주변 기기)을 허용해 줘.");
            return;
        }
        begin(call);
    }

    private static String aliasForSdk() {
        if (Build.VERSION.SDK_INT >= 33) return "nearbyApi33";
        if (Build.VERSION.SDK_INT >= 31) return "nearbyApi31";
        return "nearbyLegacy";
    }

    private void begin(PluginCall call) {
        String deviceId = clean(call.getString("deviceId", ""));
        String name = clean(call.getString("name", "MySocial"));
        if (deviceId.isEmpty()) {
            call.reject("기기 식별자를 만들지 못했어.");
            return;
        }
        selfDeviceId = deviceId;
        selfName = name.isEmpty() ? "MySocial 사용자" : name;
        peers.clear();

        AdvertisingOptions advertisingOptions =
            new AdvertisingOptions.Builder().setStrategy(Strategy.P2P_CLUSTER).build();
        DiscoveryOptions discoveryOptions =
            new DiscoveryOptions.Builder().setStrategy(Strategy.P2P_CLUSTER).build();

        try {
            client().startAdvertising(endpointName(), SERVICE_ID, lifecycle, advertisingOptions)
                .addOnSuccessListener(unused -> client()
                    .startDiscovery(SERVICE_ID, discovery, discoveryOptions)
                    .addOnSuccessListener(unused2 -> {
                        running = true;
                        call.resolve(state());
                        notifyState();
                    })
                    .addOnFailureListener(e -> {
                        client().stopAdvertising();
                        call.reject("근거리 검색을 시작하지 못했어. 블루투스와 Wi-Fi를 켜 줘. (" + code(e) + ")");
                    }))
                .addOnFailureListener(e -> call.reject(
                    "근거리 광고를 시작하지 못했어. 블루투스와 Wi-Fi를 켜 줘. (" + code(e) + ")"));
        } catch (Exception e) {
            call.reject("근거리 모드를 시작하지 못했어.");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopInternal();
        call.resolve();
    }

    private void stopInternal() {
        running = false;
        try {
            if (client != null) {
                client.stopAdvertising();
                client.stopDiscovery();
                client.stopAllEndpoints();
            }
        } catch (Exception ignored) {
        }
        peers.clear();
        notifyPeers();
        notifyState();
    }

    @PluginMethod
    public void connect(PluginCall call) {
        if (!running) {
            call.reject("근거리 모드를 먼저 켜 줘.");
            return;
        }
        String targetId = clean(call.getString("id", ""));
        Peer peer = findByDeviceId(targetId);
        if (peer == null) {
            call.reject("그 기기를 찾지 못했어. 다시 검색해 줘.");
            return;
        }
        if (peer.connected) {
            call.resolve();
            return;
        }
        try {
            client().requestConnection(endpointName(), peer.endpointId, lifecycle)
                .addOnSuccessListener(unused -> call.resolve())
                .addOnFailureListener(e -> call.reject("연결 요청에 실패했어. (" + code(e) + ")"));
        } catch (Exception e) {
            call.reject("연결 요청에 실패했어.");
        }
    }

    @PluginMethod
    public void send(PluginCall call) {
        String targetId = clean(call.getString("id", ""));
        String text = call.getString("text", "");
        String msgId = call.getString("msgId", "");
        if (targetId.isEmpty() || text == null || text.trim().isEmpty()) {
            call.reject("보낼 메시지가 비어 있어.");
            return;
        }
        if (text.length() > 2000) text = text.substring(0, 2000);
        Peer peer = findByDeviceId(targetId);
        if (peer == null || !peer.connected) {
            call.reject("아직 연결되지 않았어. 상대를 다시 골라 줘.");
            return;
        }
        try {
            JSONObject json = new JSONObject();
            json.put("type", "msg");
            json.put("deviceId", selfDeviceId);
            json.put("name", selfName);
            json.put("text", text);
            json.put("msgId", msgId);
            Long at = call.getLong("at", System.currentTimeMillis());
            json.put("at", at == null ? System.currentTimeMillis() : at.longValue());
            Payload payload = Payload.fromBytes(json.toString().getBytes(StandardCharsets.UTF_8));
            final String endpointId = peer.endpointId;
            client().sendPayload(Collections.singletonList(endpointId), payload)
                .addOnSuccessListener(unused -> call.resolve())
                .addOnFailureListener(e -> call.reject("메시지를 보내지 못했어. (" + code(e) + ")"));
        } catch (Exception e) {
            call.reject("메시지를 보내지 못했어.");
        }
    }

    @PluginMethod
    public void drain(PluginCall call) {
        JSArray out = new JSArray();
        for (JSObject item : pending) out.put(item);
        pending.clear();
        JSObject result = new JSObject();
        result.put("messages", out);
        call.resolve(result);
    }

    @PluginMethod
    public void getState(PluginCall call) {
        call.resolve(state());
    }

    private final ConnectionLifecycleCallback lifecycle = new ConnectionLifecycleCallback() {
        @Override
        public void onConnectionInitiated(String endpointId, ConnectionInfo info) {
            String deviceId = "";
            String name = info.getEndpointName();
            String[] parts = name.split("\\|", 3);
            if (parts.length == 3 && PREFIX.equals(parts[0])) {
                deviceId = parts[1];
                name = parts[2];
            }
            if (deviceId.isEmpty() || deviceId.equals(selfDeviceId)) {
                client().rejectConnection(endpointId);
                return;
            }
            peers.put(endpointId, new Peer(endpointId, deviceId, name, false));
            notifyPeers();
            client().acceptConnection(endpointId, payloads);
        }

        @Override
        public void onConnectionResult(String endpointId, ConnectionResolution resolution) {
            Peer peer = peers.get(endpointId);
            if (peer == null) return;
            if (resolution.getStatus().isSuccess()) {
                peer.connected = true;
                notifyPeers();
                JSObject event = new JSObject();
                event.put("id", peer.deviceId);
                event.put("name", peer.name);
                notifyListeners("connected", event);
            } else {
                peers.remove(endpointId);
                notifyPeers();
                JSObject event = new JSObject();
                event.put("id", peer.deviceId);
                event.put("name", peer.name);
                notifyListeners("error", event);
            }
        }

        @Override
        public void onDisconnected(String endpointId) {
            Peer peer = peers.remove(endpointId);
            notifyPeers();
            if (peer != null) {
                JSObject event = new JSObject();
                event.put("id", peer.deviceId);
                event.put("name", peer.name);
                notifyListeners("disconnected", event);
            }
        }
    };

    private final EndpointDiscoveryCallback discovery = new EndpointDiscoveryCallback() {
        @Override
        public void onEndpointFound(String endpointId, DiscoveredEndpointInfo info) {
            String[] parts = info.getEndpointName().split("\\|", 3);
            if (parts.length != 3 || !PREFIX.equals(parts[0])) return;
            String deviceId = parts[1];
            if (deviceId.isEmpty() || deviceId.equals(selfDeviceId)) return;
            Peer existing = peers.get(endpointId);
            if (existing != null && existing.connected) {
                existing.name = parts[2];
            } else {
                peers.put(endpointId, new Peer(endpointId, deviceId, parts[2], false));
            }
            notifyPeers();
        }

        @Override
        public void onEndpointLost(String endpointId) {
            Peer peer = peers.get(endpointId);
            if (peer != null && !peer.connected) {
                peers.remove(endpointId);
                notifyPeers();
            }
        }
    };

    private final PayloadCallback payloads = new PayloadCallback() {
        @Override
        public void onPayloadReceived(String endpointId, Payload payload) {
            if (payload.getType() != Payload.Type.BYTES || payload.asBytes() == null) return;
            try {
                JSONObject json = new JSONObject(
                    new String(payload.asBytes(), StandardCharsets.UTF_8));
                if (!"msg".equals(json.optString("type"))) return;
                Peer peer = peers.get(endpointId);
                String deviceId = json.optString("deviceId", "");
                String name = json.optString("name", "");
                if (deviceId.isEmpty() && peer != null) deviceId = peer.deviceId;
                if (name.isEmpty() && peer != null) name = peer.name;
                if (deviceId.isEmpty() || deviceId.equals(selfDeviceId)) return;
                JSObject event = new JSObject();
                event.put("deviceId", deviceId);
                event.put("name", name);
                event.put("text", json.optString("text", ""));
                event.put("msgId", json.optString("msgId", ""));
                event.put("at", json.optLong("at", System.currentTimeMillis()));
                if (pending.size() >= MAX_PENDING) pending.remove(0);
                pending.add(event);
                notifyListeners("message", event);
            } catch (Exception ignored) {
            }
        }

        @Override
        public void onPayloadTransferUpdate(String endpointId, PayloadTransferUpdate update) {
        }
    };

    private JSObject state() {
        JSObject result = new JSObject();
        result.put("running", running);
        result.put("peers", peersArray());
        return result;
    }

    private JSArray peersArray() {
        JSArray array = new JSArray();
        for (Peer peer : peers.values()) {
            JSObject item = new JSObject();
            item.put("id", peer.deviceId);
            item.put("name", peer.name);
            item.put("connected", peer.connected);
            array.put(item);
        }
        return array;
    }

    private void notifyPeers() {
        try {
            JSObject event = new JSObject();
            event.put("peers", peersArray());
            notifyListeners("peers", event);
        } catch (Exception ignored) {
        }
    }

    private void notifyState() {
        try {
            JSObject event = new JSObject();
            event.put("running", running);
            notifyListeners("state", event);
        } catch (Exception ignored) {
        }
    }

    private Peer findByDeviceId(String deviceId) {
        for (Peer peer : peers.values()) {
            if (peer.deviceId.equals(deviceId)) return peer;
        }
        return null;
    }

    private String endpointName() {
        String safeName = selfName.replace("|", "/");
        if (safeName.length() > 40) safeName = safeName.substring(0, 40);
        return PREFIX + "|" + selfDeviceId + "|" + safeName;
    }

    private static String clean(String value) {
        if (value == null) return "";
        return value.replace("|", "").trim();
    }

    private static int code(Exception e) {
        if (e instanceof com.google.android.gms.common.api.ApiException) {
            return ((com.google.android.gms.common.api.ApiException) e).getStatusCode();
        }
        return -1;
    }

    @Override
    protected void handleOnDestroy() {
        stopInternal();
        super.handleOnDestroy();
    }
}
