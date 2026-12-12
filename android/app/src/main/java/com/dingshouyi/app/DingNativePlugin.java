package com.dingshouyi.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;
import java.util.UUID;

@CapacitorPlugin(name = "DingNative")
public class DingNativePlugin extends Plugin {
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;

    @Override
    public void load() {
        super.load();
        initTts();
    }

    private synchronized void initTts() {
        if (tts != null) return;
        Context ctx = getContext();
        if (ctx == null) return;
        tts = new TextToSpeech(ctx.getApplicationContext(), status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                int res = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(Locale.CHINESE);
                }
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                tts.setAudioAttributes(attrs);
                ttsReady = true;
            }
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        float rate = call.getFloat("rate", 1.05f);
        float volume = call.getFloat("volume", 1.0f);

        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }

        if (tts == null) {
            initTts();
        }
        if (tts == null || !ttsReady) {
            call.reject("Android TextToSpeech 尚未初始化完成");
            return;
        }

        String utteranceId = "dsy-" + UUID.randomUUID();
        tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));

        Bundle params = new Bundle();
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, Math.max(0.1f, Math.min(1.0f, volume)));

        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String id) {}

            @Override
            public void onDone(String id) {
                if (utteranceId.equals(id)) {
                    call.resolve();
                }
            }

            @Override
            public void onError(String id) {
                if (utteranceId.equals(id)) {
                    call.reject("语音播报失败");
                }
            }
        });

        int queued = tts.speak(text, TextToSpeech.QUEUE_ADD, params, utteranceId);
        if (queued != TextToSpeech.SUCCESS) {
            call.reject("Android TTS 队列添加失败");
        }
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        if (tts != null) {
            tts.stop();
        }
        call.resolve();
    }

    @PluginMethod
    public void openNeteaseLogin(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity 不可用");
            return;
        }
        Intent intent = new Intent(activity, NeteaseLoginActivity.class);
        startActivityForResult(call, intent, "handleLoginResult");
    }

    @ActivityCallback
    private void handleLoginResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            String cookie = result.getData().getStringExtra(NeteaseLoginActivity.EXTRA_COOKIE);
            if (cookie != null && !cookie.isEmpty()) {
                JSObject ret = new JSObject();
                ret.put("cookie", cookie);
                call.resolve(ret);
                return;
            }
        }
        call.reject("已取消登录");
    }

    @PluginMethod
    public void setKeepAlive(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        String title = call.getString("title", "叮收益正在监听模组收益");
        String text = call.getString("text", "定时统计与语音播报运行中");
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }

        Intent serviceIntent = new Intent(ctx, MonitorKeepAliveService.class);
        serviceIntent.putExtra(MonitorKeepAliveService.EXTRA_TITLE, title);
        serviceIntent.putExtra(MonitorKeepAliveService.EXTRA_TEXT, text);

        try {
            if (enabled) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ctx.startForegroundService(serviceIntent);
                } else {
                    ctx.startService(serviceIntent);
                }
            } else {
                ctx.stopService(serviceIntent);
            }
        } catch (Exception ignored) {
            // Do not crash if background restriction blocks starting service
        }
        call.resolve();
    }

    @PluginMethod
    public void setIdleTimerDisabled(PluginCall call) {
        boolean disabled = Boolean.TRUE.equals(call.getBoolean("disabled", false));
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                if (disabled) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
            ttsReady = false;
        }
        super.handleOnDestroy();
    }
}
